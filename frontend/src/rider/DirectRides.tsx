import {
  type Arrival,
  type DirectRoute,
  destination,
  directRoutes,
  type Leg,
  type Stop,
} from "@aayo/transit";
import { BusFront, ChevronDown, ChevronRight, ChevronUp, X } from "lucide-react";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { showBelow } from "../focus";
import { BoardingHelp } from "./BoardingHelp";
import { Badge, Fare, icons } from "./common";
import { useLanguage } from "./language";
import { type Feed, useNetwork } from "./network";
import { useListOption } from "./PanelLists";
import { Modal, Results } from "./Search";

type Props = {
  service: DirectRoute;
  remember?: boolean;
  recommended?: Leg;
  loading: boolean;
  now: number;
  onRide: (entry: Arrival) => void;
  onLine: (leg: Leg) => void;
};

export function DirectRides({
  service,
  remember,
  recommended,
  now,
  loading,
  onRide,
  onLine,
}: Props) {
  const { line, from, direction, stops, rideSeconds, rides } = service;
  const { route } = line;
  const { t, mode, name, min, when, time, frequency } = useLanguage();
  const [expanded, setExpanded] = useListOption(remember ? `rides:${route.id}` : undefined, false);
  const Icon = icons[route.mode];
  const first = rides.slice(0, 2);
  const later = rides.slice(2);
  const best = later.find(({ entry }) => entry.vehicle.id === recommended?.vehicleId);
  const more = later.length - (best ? 1 : 0);
  const end = name(destination(line, direction));
  const render = ({ entry, arrival }: DirectRoute["rides"][number]) => {
    const { vehicle, at, afterTurn } = entry;
    const wait = (at - now) / 1000;
    const earliest = vehicle.id === recommended?.vehicleId;
    return (
      <button
        type="button"
        key={vehicle.id}
        className="list-row direct-ride"
        data-item={`unit:${vehicle.id}`}
        data-best={earliest}
        onClick={() => onRide(entry)}
      >
        <Icon />
        <span className="row-text">
          <strong>{vehicle.name}</strong>
          {earliest && entry !== rides[0].entry && (
            <span className="overtaking">{t("Earliest arrival", "सबैभन्दा छिटो पुग्ने")}</span>
          )}
          <small>
            {t("Departs", "छुट्ने समय")} {time(at)}
          </small>
          {afterTurn && <span className="later-trip">{t("After turnaround", "फर्केपछि")}</span>}
        </span>
        <span className="eta">
          <strong className={wait < 180 ? "soon" : ""}>{when(wait)}</strong>
          <small>
            {t("Arrives", "पुग्ने समय")} {time(arrival)}
          </small>
        </span>
        <ChevronRight className="chevron" />
      </button>
    );
  };
  return (
    <section className="direct-service" aria-label={`${route.code} · ${end}`}>
      <button
        className="leg-button"
        data-item={`line:${route.id}`}
        type="button"
        onClick={() => onLine({ ...service, departure: null, vehicleId: null })}
      >
        <Badge route={route} />
        <span className="row-text">
          <strong>
            {t("Towards", "गन्तव्य")} {end}
          </strong>
          <small>
            {mode(route.mode)} · {t(stops === 1 ? "1 stop" : `${stops} stops`, `${stops} बिसौनी`)}
            {" · "}
            {min(Math.ceil(rideSeconds / 60))} · <Fare amount={route.fare} />
          </small>
          {!rides.length && route.frequency && <small>{frequency(route.frequency)}</small>}
        </span>
        <ChevronRight className="chevron" />
      </button>
      <div className="leg-boarding">
        <BoardingHelp stop={from} line={line} direction={direction} />
      </div>
      {rides.length ? (
        <>
          {first.map(render)}
          {best && (!expanded || !more) && render(best)}
          {more > 0 && (
            <button
              type="button"
              className="more-rides quiet"
              data-item={`more:${route.id}`}
              aria-expanded={expanded}
              onClick={({ currentTarget }) => {
                if (!expanded) showBelow(currentTarget);
                setExpanded(!expanded);
              }}
            >
              {expanded ? (
                <>
                  <ChevronUp />
                  {t("Fewer vehicles", "थोरै सवारी देखाउनुहोस्")}
                </>
              ) : (
                <>
                  <ChevronDown />
                  {t(more === 1 ? "1 more vehicle" : `${more} more vehicles`, `थप ${more} सवारी`)}
                </>
              )}
            </button>
          )}
          {expanded && more > 0 && (
            <Results
              remember={remember ? `rides:${route.id}` : undefined}
              items={later}
              render={render}
              continuous
              more={t("More vehicles", "थप सवारी")}
            />
          )}
        </>
      ) : (
        <p className="direct-no-time">
          {loading
            ? t("Checking departures…", "प्रस्थान समय खोज्दैछौँ…")
            : t("No departure estimate in this direction.", "यो दिशामा प्रस्थानको अनुमान छैन।")}
        </p>
      )}
    </section>
  );
}

/** An incomplete forecast can still tell a rider which vehicles reach the
 * first interchange. Keep that stop fixed while the open list refreshes. */
export function FirstRides({
  from,
  services,
  timed,
  summary,
  feed,
  onLeg,
}: {
  from: Stop;
  services?: DirectRoute[];
  timed: boolean;
  summary: RefObject<HTMLDivElement | null>;
  feed: Feed;
  onLeg: (leg: Leg) => void;
}) {
  const { name, t, when } = useLanguage();
  const { index } = useNetwork();
  const [open, setOpen] = useState<Stop | null>();
  const button = useRef<HTMLButtonElement>(null);
  // Only restore focus on dismissal (null), never on initial load (undefined).
  // A new forecast can remove the button or replace it while the list is open.
  useLayoutEffect(() => {
    if (open === null) (button.current ?? summary.current)?.focus();
  }, [open, summary]);
  const next = services?.[0]?.rides[0]?.entry;
  const to = open ?? services?.[0]?.to;
  if (!to || (!next && !open)) return null;
  const routes =
    services?.[0]?.to === to ? services : directRoutes(index, feed.board, from.id, to.id);
  const title = t(`First ride to ${name(to)}`, `${name(to)}सम्मको पहिलो सवारी`);
  function close() {
    setOpen(null);
  }
  return (
    <>
      {next && (
        <button
          type="button"
          ref={button}
          className="list-row first-ride"
          data-item={`first:${to.id}`}
          aria-haspopup="dialog"
          onClick={() => setOpen(to)}
        >
          <span className="stop-icon">
            <BusFront />
          </span>
          <span className="row-text">
            <strong>{title}</strong>
            <small>
              {next.line.route.code} · {next.vehicle.name} · {when((next.at - feed.now) / 1000)}
              {next.afterTurn && ` · ${t("After turnaround", "फर्केपछि")}`}
            </small>
          </span>
          <ChevronRight className="chevron" />
        </button>
      )}
      {open && (
        <Modal label={title} close={close}>
          <div className="modal-head">
            <h2 className="flex-1 font-semibold">{title}</h2>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Close", "बन्द")}
              onClick={close}
            >
              <X />
            </button>
          </div>
          <div className="modal-scroll">
            <div className="nearby-details">
              <h3>{t(`From ${name(from)}`, `सुरु: ${name(from)}`)}</h3>
              <p>
                {t(
                  "Times and fares cover the first ride only. Check onward service before boarding.",
                  "समय र भाडा पहिलो सवारीका लागि मात्र हो। चढ्नुअघि अर्को सवारी पक्का गर्नुहोस्।",
                )}
              </p>
              {timed && (
                <p role="status">
                  {t(
                    "Times are now available for the full trip. Close to see them.",
                    "पूरै यात्राको समय अब उपलब्ध छ। हेर्न यो सूची बन्द गर्नुहोस्।",
                  )}
                </p>
              )}
            </div>
            {routes.map((service) => (
              <DirectRides
                key={service.line.route.id}
                service={service}
                now={feed.now}
                loading={feed.loading}
                onLine={onLeg}
                onRide={(entry) =>
                  onLeg({ ...service, departure: entry.at, vehicleId: entry.vehicle.id })
                }
              />
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
