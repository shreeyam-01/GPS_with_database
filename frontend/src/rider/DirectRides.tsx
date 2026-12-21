import { type Arrival, type DirectRoute, destination, type Leg } from "@aayo/transit";
import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react";
import { useState } from "react";
import { BoardingHelp } from "./BoardingHelp";
import { Badge, icons } from "./common";
import { useLanguage } from "./language";
import { Results } from "./Search";

type Props = {
  service: DirectRoute;
  recommended?: Leg;
  loading: boolean;
  now: number;
  onRide: (entry: Arrival) => void;
  onLine: (leg: Leg) => void;
};

export function DirectRides({ service, recommended, now, loading, onRide, onLine }: Props) {
  const { line, from, direction, stops, rideSeconds, rides } = service;
  const { route } = line;
  const { t, mode, name, min, money, when, time } = useLanguage();
  const [expanded, setExpanded] = useState(false);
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
            {min(Math.ceil(rideSeconds / 60))} · {money(route.fare)}
          </small>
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
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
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
