import {
  destination,
  FRESH_MS,
  type Line,
  type Stop,
  type TrackedVehicle,
  upcoming,
} from "@aayo/transit";
import { Link, useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowLeftRight,
  BusFront,
  ChevronRight,
  MapPinOff,
  MessageSquareText,
  Pause,
  Play,
  Radio,
  TriangleAlert,
} from "lucide-react";
import {
  Component,
  createRef,
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { inMap } from "../map/viewport";
import type { Rides } from "./approaches";
import { useBoardingHelp } from "./BoardingHelp";
import {
  Badge,
  Empty,
  type Favorites,
  icons,
  LoadingVehicles,
  RidesFromHere,
  Save,
  VehicleRow,
} from "./common";
import { useLanguage } from "./language";
import type { Selection } from "./navigation";
import { type Feed, useDepartureTimer, useNetwork } from "./network";
import { laterRide, tripEnded } from "./scheduled";
import { VehicleProgress } from "./VehicleProgress";

type Props = {
  animate: boolean;
  toggleMotion?: () => void;
  line: Line;
  feed: Feed;
  vehicle?: TrackedVehicle;
  alternatives?: Rides;
  missing: boolean;
  selection: Selection;
  favorites: Favorites;
  back: () => void;
  onStop: (s: Stop) => void;
  onContinue?: (s: Stop) => void;
  onVehicle: (v: TrackedVehicle) => void;
  trackCurrent: (v: TrackedVehicle) => void;
  showLine: (reverse: boolean, keepRide?: boolean) => void;
};

function reveal(target: HTMLElement | null) {
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "nearest" });
}

// A keyed row can lose native focus when React moves or removes its DOM
// node. Capture focus before that happens, and leave other controls alone.
class VehicleList extends Component<{
  children: ReactNode;
  button: RefObject<HTMLButtonElement | null>;
}> {
  private list = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate() {
    const row = document.activeElement;
    return row instanceof HTMLButtonElement && this.list.current?.contains(row)
      ? { row, top: row.offsetTop }
      : null;
  }

  componentDidUpdate(
    _props: unknown,
    _state: unknown,
    before: { row: HTMLButtonElement; top: number } | null,
  ) {
    if (!before) return;
    const { row, top } = before;
    if (!row.isConnected) reveal(this.props.button.current);
    else if (row !== document.activeElement || row.offsetTop !== top) reveal(row);
  }

  render() {
    return <div ref={this.list}>{this.props.children}</div>;
  }
}

function useRideFocus(routeId: string, vehicleId: string | undefined, loading: boolean) {
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const card = useRef<HTMLElement>(null);
  const waitingAt = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!vehicleId) return;
    return router.subscribe("onRendered", ({ fromLocation }) => {
      if (fromLocation?.pathname !== "/suggest") return;
      const from = fromLocation.state.vehicleCard;
      if (from?.id !== vehicleId || from.routeId !== routeId) return;
      // The signal may have expired while the rider was writing.
      reveal(card.current ?? heading.current);
      if (loading) waitingAt.current = heading.current?.closest(".panel-body")?.scrollTop;
    });
  }, [router, routeId, vehicleId, loading]);
  useLayoutEffect(() => {
    // Reloading the form clears the cached feed. When the first fix arrives,
    // leave the rider alone if they have already moved on or scrolled.
    if (loading || waitingAt.current === undefined) return;
    const scroll = waitingAt.current;
    waitingAt.current = undefined;
    const panel = heading.current?.closest(".panel-body");
    if (document.activeElement === heading.current && panel?.scrollTop === scroll)
      reveal(card.current);
  }, [loading]);
  return { heading, card };
}

export function LineDetails({
  animate,
  toggleMotion,
  line,
  feed,
  vehicle,
  alternatives,
  missing,
  selection,
  favorites,
  back,
  onStop,
  onContinue,
  onVehicle,
  trackCurrent,
  showLine,
}: Props) {
  const { t, mode, name, changeAt, money, when, time } = useLanguage();
  const { network } = useNetwork();
  const [list, setList] = useState(false);
  const [earlier, setEarlier] = useState(false);
  // A detour can cross the line in either direction. Keep the selected
  // terminal and both stops until a usable fix confirms the current run.
  const matched = vehicle?.offRoute ? undefined : vehicle;
  const unknownDirection = vehicle?.offRoute && selection.reverse === undefined;
  const scheduled = laterRide(selection, matched, feed.board, feed.now);
  const direction = scheduled?.direction ?? matched?.direction ?? (selection.reverse ? -1 : 1);
  const route = line.route;
  const { heading, card } = useRideFocus(route.id, selection.vehicle, feed.loading);
  const listButton = useRef<HTMLButtonElement>(null);
  const Icon = icons[route.mode];
  const stops = direction === 1 ? line.stops : [...line.stops].reverse();
  const units = feed.fresh.filter((v) => v.routeId === route.id);
  const age = vehicle ? Math.max(0, feed.now - vehicle.recordedAt) : 0;
  const stale = age > FRESH_MS;
  const ended = matched && !scheduled && tripEnded(selection, matched, feed.board);
  const current = matched && !scheduled ? upcoming(line, matched, feed.now) : [];
  const predictions = scheduled?.timeline ?? current;
  const next = scheduled ? undefined : predictions[0]?.stop.id;
  const passedCount = next ? stops.findIndex((s) => s.id === next) : 0;
  // A fresh report can change the boarding time. Once the stop is behind
  // this vehicle, keep the rider's destination but drop the departure.
  const boarding =
    scheduled ??
    (!ended && selection.boarding && selection.boarding !== stops.at(-1)?.id
      ? current.find((p) => p.stop.id === selection.boarding)
      : undefined);
  const fallback = useCallback(() => card.current ?? heading.current, [card, heading]);
  const guide = useBoardingHelp(
    boarding ? { line, direction, stop: boarding.stop } : undefined,
    fallback,
  );
  const times = new Map(predictions.map((p) => [p.stop.id, p.at]));
  // The planned change stays useful after this vehicle moves on, turns at
  // its terminal or loses GPS. Only show an arrival while it's still ahead.
  const start = line.stops.findIndex((s) => s.id === selection.boarding);
  const reverse = selection.reverse ?? direction === -1;
  const target =
    start >= 0
      ? line.stops.find((s, i) => s.id === selection.alight && (reverse ? i < start : i > start))
      : undefined;
  const alight = !ended && target && times.has(target.id) ? target : undefined;
  const alightAt = alight && times.get(alight.id);
  // A vehicle card follows the rider to the next change. Without a timed
  // ride, a tap on an interchange opens the route starting at that change.
  const boardingChange =
    target && !vehicle && selection.boarding !== selection.from ? line.stops[start] : undefined;
  const alightingChange = target?.id !== selection.to ? target : undefined;
  const change = selection.vehicle
    ? (alightingChange ?? boardingChange)
    : (boardingChange ?? alightingChange);
  const instruction = alight && alightAt !== undefined && (
    <p className="alight-selection">
      <strong>
        {alight.id === selection.to
          ? `${t("Get off at", "ओर्लने बिसौनी")} ${name(alight)}`
          : changeAt(alight)}
      </strong>{" "}
      <span className="whitespace-nowrap">· {time(alightAt)}</span>
    </p>
  );
  const onward = onContinue && change && change.id !== selection.from && (
    <div className="transfer-row">
      {instruction || <strong>{name(change)}</strong>}
      <RidesFromHere stop={change} select={onContinue} />
    </div>
  );
  let deadline = scheduled?.departAt ?? current[0]?.departAt;
  const replacement = (v: TrackedVehicle) =>
    v === vehicle && (ended || scheduled) ? undefined : alternatives?.get(v.id)?.entry;
  if (alternatives) {
    const first = alternatives.values().next().value?.entry.at;
    if (first !== undefined && (deadline === undefined || first < deadline)) deadline = first;
    // A feeder can leave the original stop before the selected connection.
    if (
      selection.from &&
      (selection.from !== selection.boarding || selection.to !== selection.alight)
    ) {
      const feeder = feed.board.get(selection.from)?.[0]?.at;
      if (feeder !== undefined && (deadline === undefined || feeder < deadline)) deadline = feeder;
    }
    if (list) {
      units.sort((a, b) => {
        const x = replacement(a);
        const y = replacement(b);
        if (!x || !y) return x ? -1 : y ? 1 : 0;
        return x.at - y.at || a.id.localeCompare(b.id);
      });
    }
  }
  if (!vehicle) {
    for (const stop of stops) {
      const departure = feed.board
        .get(stop.id)
        ?.find((a) => a.line === line && a.direction === direction);
      if (departure) {
        times.set(stop.id, departure.at);
        if (deadline === undefined || departure.at < deadline) deadline = departure.at;
      }
    }
  }
  useDepartureTimer(feed, deadline);
  const timelineLabel = scheduled
    ? t("Scheduled trip", "निर्धारित यात्रा")
    : !times.size
      ? t("Route stops", "मार्गका बिसौनीहरू")
      : vehicle
        ? t("Estimated arrivals for this vehicle", "यो सवारीको अनुमानित आगमन")
        : t("Next departure at each stop", "हरेक बिसौनीबाट अर्को प्रस्थान");
  return (
    <>
      <div className="line-header">
        <div className={`detail-bar${selection.vehicle ? " tracking-bar" : ""}`}>
          <button type="button" onClick={back} className="quiet" aria-label={t("Back", "पछाडि")}>
            <ArrowLeft />
            <span>{t("Back", "पछाडि")}</span>
          </button>
          <Save id={`line:${route.id}`} favorites={favorites} />
        </div>
        <div className="line-title">
          <Badge route={route} />
          <div className="min-w-0 flex-1">
            <h1 ref={heading} tabIndex={-1}>
              {unknownDirection
                ? t("Direction unknown", "दिशा खुलेको छैन")
                : name(destination(line, direction))}
            </h1>
            <p>
              {unknownDirection
                ? `${name(stops[0])} ↔ ${name(destination(line, direction))}`
                : `${t("From", "सुरु")} ${name(stops[0])}`}
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            title={t("Reverse direction", "दिशा बदल्नुहोस्")}
            aria-label={t("Reverse direction", "दिशा बदल्नुहोस्")}
            onClick={() => showLine(direction === 1)}
          >
            <ArrowLeftRight />
          </button>
        </div>
      </div>
      {vehicle && (
        <section className="vehicle-card" aria-label={vehicle.name} ref={card} tabIndex={-1}>
          <div className="flex items-center justify-between gap-2">
            <strong className="flex min-w-0 items-center gap-2">
              <Icon />
              <span className="truncate">{vehicle.name}</span>
            </strong>
            <span className="flex shrink-0 items-center gap-1.5">
              <Radio />
              {t(`${Math.floor(age / 1000)}s ago`, `${Math.floor(age / 1000)} सेकेन्ड अघि`)}
            </span>
          </div>
          {boarding && (
            <div className="boarding-selection">
              <div>
                <strong>
                  {t("Board at", "चढ्ने बिसौनी")} {name(boarding.stop)}
                </strong>
                <span className="block">
                  {t("Departs", "छुट्ने समय")} {time(boarding.departAt)} ·{" "}
                  <span className="whitespace-nowrap">
                    {when((boarding.departAt - feed.now) / 1000)}
                  </span>
                </span>
              </div>
              {guide.trigger}
            </div>
          )}
          {onward || instruction}
          {!inMap(vehicle.point) && (
            <p className="warning" role="status">
              {t(
                "Outside map coverage. Showing the route.",
                "नक्साको क्षेत्र बाहिर छ। मार्ग देखाइएको छ।",
              )}
              <span className="block" dir="ltr">
                {vehicle.point[1].toFixed(5)}°&nbsp;N, {vehicle.point[0].toFixed(5)}°&nbsp;E
              </span>
            </p>
          )}
          {vehicle.offRoute || stale ? (
            <p className="warning flex items-center gap-2">
              <TriangleAlert />
              {stale
                ? t("Signal delayed. Last position only.", "पछिल्लो स्थान मात्र।")
                : t("Off route. Predictions paused.", "मार्ग बाहिर। समय उपलब्ध छैन।")}
            </p>
          ) : scheduled ? (
            <>
              <p>
                {t("Currently towards", "अहिले जाँदै")} {name(destination(line, vehicle.direction))}
              </p>
              <button type="button" className="quiet" onClick={() => trackCurrent(vehicle)}>
                {t("Track current trip", "हालको यात्रा हेर्नुहोस्")} <ChevronRight />
              </button>
            </>
          ) : next ? (
            <VehicleProgress
              clock={feed.motionClock}
              line={line}
              vehicle={vehicle}
              next={predictions[0].stop}
            />
          ) : (
            <p>{t("No upcoming stops", "आगामी बिसौनी छैन")}</p>
          )}
          {ended && !stale && (
            <p className="warning" role="status">
              {t(
                "Selected trip no longer active. Showing the current direction.",
                "छानिएको यात्रा सकियो। अहिलेको दिशा देखाइएको छ।",
              )}
            </p>
          )}
          <p className="break-all">
            {t("Vehicle ID", "सवारी आईडी")}: {vehicle.id}
            {network.demo &&
              ` · ${vehicle.simulated ? t("Simulated", "सिमुलेसन") : t("GPS device", "जीपीएस उपकरण")}`}
          </p>
          <div className="vehicle-links">
            <button
              type="button"
              className="quiet"
              onClick={() => showLine(direction === -1, !ended && !!target)}
            >
              {t("Show full route", "पूरै मार्ग हेर्नुहोस्")}
              <ChevronRight />
            </button>
            {toggleMotion && !stale && !vehicle.offRoute && (
              <button type="button" className="quiet" onClick={toggleMotion}>
                {animate ? <Pause /> : <Play />}
                {animate ? t("Pause motion", "चाल रोक्नुहोस्") : t("Resume motion", "चाल देखाउनुहोस्")}
              </button>
            )}
            {vehicle.suggestionBox && (
              <Link
                to="/suggest"
                search={{ vehicle: vehicle.id, box: vehicle.suggestionBox, poster: undefined }}
                state={{
                  vehicleCard: {
                    id: vehicle.id,
                    routeId: vehicle.routeId,
                    box: vehicle.suggestionBox,
                  },
                }}
                className="quiet"
              >
                <MessageSquareText />
                {t("Leave a private suggestion", "निजी सुझाव दिनुहोस्")}
              </Link>
            )}
          </div>
        </section>
      )}
      {guide.dialog}
      {missing && (
        <div className="vehicle-status">
          <p className={feed.loading ? "" : "warning"} role="status">
            {feed.loading ? <Radio /> : <MapPinOff />}
            {feed.loading
              ? t("Checking GPS…", "जीपीएस जाँच्दैछौँ…")
              : t("Vehicle signal unavailable", "सवारीको स्थान उपलब्ध छैन")}
          </p>
          {!!alternatives?.size && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setList(true);
                listButton.current?.focus({ preventScroll: true });
                listButton.current?.scrollIntoView({ block: "start" });
              }}
            >
              {t("Other departures", "अरू सवारी हेर्नुहोस्")} <ChevronRight />
            </button>
          )}
        </div>
      )}
      {!vehicle && onward}
      <p className="line-meta">
        {mode(route.mode)} <span>·</span> {t(`${stops.length} stops`, `${stops.length} बिसौनी`)}{" "}
        <span>·</span> {(line.length / 1000).toFixed(1)} km <span>·</span> {money(route.fare)}
      </p>
      <div className="segmented">
        <button type="button" aria-pressed={!list} onClick={() => setList(false)}>
          {t("Stops", "बिसौनीहरू")}
        </button>
        <button type="button" ref={listButton} aria-pressed={list} onClick={() => setList(true)}>
          {t("Vehicles", "सवारीहरू")}
          {!feed.loading && ` (${units.length})`}
        </button>
      </div>
      {!list && <h2 className="section-label">{timelineLabel}</h2>}
      {!list && passedCount > 1 && (
        <button
          type="button"
          className="quiet earlier-stops"
          aria-expanded={earlier}
          onClick={() => setEarlier(!earlier)}
        >
          {earlier
            ? t("Hide earlier stops", "अघिका बिसौनी लुकाउनुहोस्")
            : t(`Show ${passedCount} earlier stops`, `अघिका ${passedCount} बिसौनी हेर्नुहोस्`)}
        </button>
      )}
      {list ? (
        <VehicleList button={listButton}>
          {feed.loading ? (
            <LoadingVehicles />
          ) : units.length ? (
            units.map((v) => (
              <VehicleRow
                key={v.id}
                line={line}
                vehicle={v}
                now={feed.now}
                departure={replacement(v)}
                onSelect={() => {
                  setList(false);
                  onVehicle(v);
                }}
              />
            ))
          ) : (
            <Empty icon={BusFront} title={t("No recent signals", "नयाँ विवरण छैन")} />
          )}
        </VehicleList>
      ) : (
        <ol className="timeline" aria-label={timelineLabel}>
          {stops.map((s, i) => {
            if (!earlier && passedCount > 1 && i < passedCount) return null;
            const at = times.get(s.id);
            const passed = vehicle && !stale && !vehicle.offRoute && at === undefined;
            return (
              <li key={s.id} className={passed ? "passed" : ""}>
                <button
                  type="button"
                  onClick={() => onStop(s)}
                  className={`timeline-row ${next === s.id ? "next" : ""}`}
                >
                  <span className="track" style={{ color: route.color }}>
                    <span />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong>{name(s)}</strong>
                    {s === alight && (
                      <small>
                        {s.id === selection.to
                          ? t("Get off here", "यहाँ ओर्लनुहोस्")
                          : t("Change here", "यहाँ बदल्नुहोस्")}
                      </small>
                    )}
                    {(i === 0 || i === stops.length - 1 || next === s.id) && (
                      <small>
                        {next === s.id
                          ? t("Next stop", "अर्को बिसौनी")
                          : scheduled && i === 0
                            ? t("Departure", "प्रस्थान")
                            : t(s.nameNe, s.name)}
                      </small>
                    )}
                  </span>
                  {at !== undefined && (
                    <span className="eta">
                      <strong>{when((at - feed.now) / 1000)}</strong>
                      {vehicle && <small>{time(at)}</small>}
                    </span>
                  )}
                  <ChevronRight className="chevron" />
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <p className="panel-note">
        {list
          ? t("Select a vehicle to follow it on the map.", "नक्सामा हेर्न सवारी छान्नुहोस्।")
          : t(
              "Select a stop to see departures in both directions.",
              "दुवै दिशाका सवारी हेर्न बिसौनी छान्नुहोस्।",
            )}{" "}
        {network.source === "pilot" && t("Fares are illustrative.", "भाडा अनुमानित छ।")}
      </p>
    </>
  );
}
