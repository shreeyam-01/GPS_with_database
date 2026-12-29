import {
  type Arrival,
  BOARDING_RADIUS,
  type Direction,
  destination,
  type Stop,
  type TrackedVehicle,
  type TransitIndex,
  upcoming,
} from "@aayo/transit";
import { useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  BusFront,
  ChevronRight,
  CirclePlay,
  CornerUpRight,
  LocateFixed,
  Navigation,
} from "lucide-react";
import { BoardingHelp } from "./BoardingHelp";
import { Badge, Empty, type Favorites, type Filter, ModeFilter, Save } from "./common";
import { useLanguage } from "./language";
import { type Feed, useDepartureTimer, useNetwork } from "./network";

type Props = {
  stop: Stop;
  sourceLine?: string;
  feed: Feed;
  favorites: Favorites;
  filter: Filter;
  setFilter: (mode: Filter) => void;
  open: (arrival: Arrival) => void;
  watch: (vehicle: TrackedVehicle) => void;
  openRoute: (id: string, direction: Direction) => void;
  plan: () => void;
  locate: () => void;
  nearby: () => void;
  distance?: number;
};

// Pick a vehicle already in motion on a line serving this area. Prefer
// one with enough running time to watch before its next simulated dwell.
function movingNearby(feed: Feed, index: TransitIndex, stop: Stop, filter: Filter) {
  if (!(index.demo || index.simulation) || feed.unavailable) return;
  const serving = index.serving.get(stop.id) ?? [];
  const lines = new Map(serving.map((l) => [l.route.id, l]));
  let best: { vehicle: TrackedVehicle; bus: boolean; score: number } | undefined;
  for (const v of feed.fresh) {
    if (
      (!index.simulation && !v.simulated) ||
      !v.speed ||
      v.offRoute ||
      feed.now - v.recordedAt > 12_000
    )
      continue;
    const line = lines.get(v.routeId);
    if (!line || (filter !== "all" && line.route.mode !== filter)) continue;
    const distance = line.offsets[line.route.stops.indexOf(stop.id)] - v.distance;
    const pause = line.offsets.some((d) => {
      const seconds = ((d - v.distance) * v.direction * 3.6) / v.speed;
      return seconds >= 0 && seconds < 30;
    });
    const bus = line.route.mode === "bus";
    const score = Math.abs(distance) + (pause ? 50_000 : 0) + (bus ? 0 : 20_000);
    if (!best || score < best.score) best = { vehicle: v, bus, score };
  }
  return best;
}

export function StopBoard({
  stop,
  sourceLine,
  feed,
  favorites,
  filter,
  setFilter,
  open,
  watch,
  openRoute,
  plan,
  locate,
  nearby,
  distance,
}: Props) {
  const { t, name, mode, when, time, frequency, distance: format } = useLanguage();
  const { index } = useNetwork();
  const router = useRouter();
  const moving = movingNearby(feed, index, stop, filter);
  const board = feed.board.get(stop.id) ?? [];
  useDepartureTimer(feed, board[0]?.at);
  const groups = new Map<string, Arrival[]>();
  for (const a of board) {
    if (filter !== "all" && a.line.route.mode !== filter) continue;
    const key = `${a.line.route.id}:${a.direction}`;
    const items = groups.get(key) ?? [];
    if (items.length < 2) items.push(a);
    groups.set(key, items);
  }
  // GPS coverage can differ by direction. Keep the catalogue useful even
  // before the first device checks in or after a feed interruption.
  // An inbound GPS fix can help someone waiting at a terminal, but gives
  // no evidence about whether the driver will make another trip.
  const incoming = new Map<string, Arrival>();
  if (!feed.unavailable)
    for (const v of feed.fresh) {
      const line = index.lines.get(v.routeId);
      if (!line || v.offRoute || destination(line, v.direction) !== stop) continue;
      const last = upcoming(line, v, feed.now).at(-1);
      if (last?.stop === stop && last.at < (incoming.get(v.routeId)?.at ?? Infinity))
        incoming.set(v.routeId, last);
    }
  const untimed = (index.serving.get(stop.id) ?? []).flatMap((line) => {
    if (filter !== "all" && line.route.mode !== filter) return [];
    return ([1, -1] as const).flatMap((direction) => {
      const key = `${line.route.id}:${direction}`;
      const end = destination(line, direction);
      if (end.id === stop.id || groups.has(key)) return [];
      return [{ key, route: line.route, direction, end, inbound: incoming.get(line.route.id) }];
    });
  });
  return (
    <>
      <div className="stop-head">
        <h1 tabIndex={-1}>{name(stop)}</h1>
        <div className="muted-info">
          {sourceLine && (
            <button
              type="button"
              className="boarding-help"
              onClick={() => router.history.back()}
              aria-label={t(`Back to ${sourceLine}`, `${sourceLine} मा फर्कनुहोस्`)}
            >
              <ArrowLeft />
              {sourceLine}
            </button>
          )}
          <span lang={t("ne", "en")}>{t(stop.nameNe, stop.name)}</span>
          {distance !== undefined && (
            <button
              className="boarding-help"
              type="button"
              aria-haspopup="dialog"
              onClick={nearby}
              title={t("Compare nearby stops", "नजिकका बिसौनी तुलना गर्नुहोस्")}
            >
              <Navigation />
              <span>{format(distance)}</span>
              <span className="sr-only">
                {t(
                  "straight-line distance. Compare nearby stops",
                  "सिधा दूरी। नजिकका बिसौनी तुलना गर्नुहोस्",
                )}
              </span>
              <ChevronRight />
            </button>
          )}
          <BoardingHelp stop={stop} openRoute={openRoute} />
        </div>
        <div className="board-actions flex items-center gap-2">
          <Save id={`stop:${stop.id}`} favorites={favorites} />
          <button
            className="directions"
            type="button"
            title={t("Directions from here", "यहाँबाट यात्रा")}
            onClick={plan}
          >
            <CornerUpRight />
            {t("Where to?", "कहाँसम्म?")}
          </button>
        </div>
      </div>
      <ModeFilter value={filter} onChange={setFilter} />
      <div className="board-head">
        <h2>
          {groups.size || feed.loading
            ? t("Next departures", "अब छुट्ने सवारी")
            : t("Routes at this stop", "यो बिसौनीका मार्गहरू")}
        </h2>
        <ModeFilter compact value={filter} onChange={setFilter} />
        {moving ? (
          <button type="button" className="watch-unit" onClick={() => watch(moving.vehicle)}>
            <CirclePlay />
            {moving.bus
              ? t("Watch a bus", "बस हेर्नुहोस्")
              : t("Watch a vehicle", "सवारी हेर्नुहोस्")}
          </button>
        ) : (
          <span className={feed.unavailable || (!feed.loading && !groups.size) ? "warning" : ""}>
            <span className="signal-dot" />
            {feed.mismatch
              ? t("Updating", "अद्यावधिक")
              : feed.unavailable
                ? t("Offline", "अफलाइन")
                : feed.loading
                  ? t("Loading", "लोड हुँदैछ")
                  : groups.size
                    ? t("Updating", "अद्यावधिक")
                    : t("No estimates", "अनुमान उपलब्ध छैन")}
          </span>
        )}
      </div>
      {feed.loading ? (
        <div
          className="skeleton"
          role="status"
          aria-label={t("Loading departures", "लोड हुँदैछ")}
        />
      ) : groups.size > 0 ? (
        [...groups.entries()].map(([key, [a, next]]) => {
          const { route } = a.line;
          const wait = (a.at - feed.now) / 1000;
          return (
            <button
              type="button"
              key={key}
              data-item={key}
              className="list-row departure"
              onClick={() => open(a)}
            >
              <Badge route={route} />
              <span className="row-text">
                <strong>{name(a.destination)}</strong>
                <small>
                  {mode(route.mode)} · {a.vehicle.name}
                </small>
                {a.afterTurn && (
                  <span className="later-trip">{t("After turnaround", "फर्केपछि")}</span>
                )}
              </span>
              <span className="eta">
                <strong className={wait < 180 ? "soon" : ""}>{when(wait)}</strong>
                <small>
                  {next
                    ? `${t("then", "त्यसपछि")} ${when((next.at - feed.now) / 1000)}`
                    : time(a.at)}
                </small>
              </span>
              <ChevronRight className="chevron" />
            </button>
          );
        })
      ) : !untimed.length ? (
        <Empty icon={BusFront} title={t("No routes for this type", "यो प्रकारका मार्ग छैनन्")}>
          <button type="button" className="quiet" onClick={() => setFilter("all")}>
            {t("Show all vehicle types", "सबै सवारी देखाउनुहोस्")}
          </button>
        </Empty>
      ) : null}
      {!feed.loading && untimed.length > 0 && (
        <>
          {groups.size > 0 && (
            <h2 className="section-label">
              {t("Directions without estimates", "समय अनुमान नभएका दिशाहरू")}
            </h2>
          )}
          {untimed.some(({ inbound }) => inbound) && (
            <p className="inbound-note">
              {t(
                "Inbound vehicles may not return. Check before boarding.",
                "आइपुग्ने सवारी फर्कने पक्का छैन। चढ्नुअघि सोध्नुहोस्।",
              )}
            </p>
          )}
          {untimed.map(({ key, route, direction, end, inbound }) => (
            <button
              type="button"
              key={key}
              data-item={key}
              className="list-row untimed"
              onClick={() => openRoute(route.id, direction)}
            >
              <Badge route={route} />
              <span className="row-text">
                <strong>{name(end)}</strong>
                <small>
                  {mode(route.mode)} ·{" "}
                  {route.frequency
                    ? frequency(route.frequency)
                    : t("View stops", "बिसौनी हेर्नुहोस्")}
                </small>
                {inbound && (
                  <small className="inbound">
                    <span>{inbound.vehicle.name}</span> ·{" "}
                    {inbound.remaining <= BOARDING_RADIUS
                      ? t("Inbound · near this terminal", "अन्तिम बिसौनी नजिकै आइपुगेको")
                      : t(
                          `Inbound · arrives ${time(inbound.at)}`,
                          `आइपुग्ने समय ${time(inbound.at)}`,
                        )}
                    <span className="sr-only">
                      {" "}
                      · {t("Departure unconfirmed", "छुट्ने समय पक्का छैन")}
                    </span>
                  </small>
                )}
              </span>
              <ChevronRight className="chevron" />
            </button>
          ))}
        </>
      )}
      <button type="button" className="near-button" onClick={locate}>
        <LocateFixed />
        {t("Find my nearest stop", "मेरो नजिकको बिसौनी")}
      </button>
      <p className="panel-note">
        {!feed.loading && untimed.length
          ? t(
              "We can’t estimate departures for routes shown without a time. Check service with the operator.",
              "समय नदेखाइएको दिशाका लागि ताजा विवरण छैन। सञ्चालकसँग सेवा पक्का गर्नुहोस्।",
            )
          : t(
              "Times are estimates based on recent vehicle positions.",
              "आगमन समय पछिल्लो स्थानमा आधारित अनुमान हो।",
            )}
      </p>
    </>
  );
}
