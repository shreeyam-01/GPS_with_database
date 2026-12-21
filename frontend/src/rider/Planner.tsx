import { destination, type Journey, type Leg, type Stop } from "@aayo/transit";
import { ArrowDownUp, ArrowRight, BusFront, ChevronRight, MapPinned, Route, X } from "lucide-react";
import { BoardingHelp } from "./BoardingHelp";
import { Badge, Empty } from "./common";
import { useLanguage } from "./language";

type Props = {
  from?: Stop;
  to?: Stop;
  loading: boolean;
  now: number;
  choose: (field: "from" | "to") => void;
  update: (from?: Stop, to?: Stop, option?: number) => void;
  options: Journey[];
  active: number;
  onLeg: (leg: Leg) => void;
};

export function Planner({ from, to, loading, now, choose, update, options, active, onLeg }: Props) {
  const { t, name, mode, time, min, money, when } = useLanguage();
  const current = options[active];
  return (
    <>
      <div className="plan-heading">
        <h1>{t("Plan a trip", "यात्रा योजना")}</h1>
        {(from || to) && (
          <button type="button" className="quiet" onClick={() => update()}>
            <X />
            {t("Clear", "हटाउनुहोस्")}
          </button>
        )}
      </div>
      <div className="plan-fields">
        <button type="button" onClick={() => choose("from")}>
          <span className="origin-dot" />
          <span>{from ? name(from) : t("Starting stop", "सुरु बिसौनी")}</span>
        </button>
        <button type="button" onClick={() => choose("to")}>
          <span className="end-dot" />
          <span>{to ? name(to) : t("Where to?", "कहाँसम्म?")}</span>
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={t("Swap stops", "बिसौनी साट्नुहोस्")}
          onClick={() => update(to, from)}
        >
          <ArrowDownUp />
        </button>
      </div>
      {!from || !to ? (
        <Empty icon={MapPinned} title={t("Choose two stops", "दुई बिसौनी छान्नुहोस्")}>
          {t(
            "See routes, transfers and estimated travel time. You can also tap a stop on the map.",
            "मार्ग, सवारी बदल्ने स्थान र अनुमानित समय हेर्नुहोस्। नक्सामा पनि बिसौनी छान्न सकिन्छ।",
          )}
        </Empty>
      ) : from.id === to.id ? (
        <Empty icon={Route} title={t("You’re already there", "तपाईं पुग्नुभएको छ")}>
          {t("Choose a different destination.", "अर्को गन्तव्य छान्नुहोस्।")}
        </Empty>
      ) : current ? (
        <>
          {options.length > 1 && (
            <div className="plan-options">
              {options.map((option, i) => (
                <button
                  type="button"
                  key={option.legs.length}
                  aria-pressed={i === active}
                  onClick={() => update(from, to, i)}
                >
                  {i === 0
                    ? t("Fastest", "छिटो")
                    : option.legs.length === 1
                      ? t("Direct", "सिधा")
                      : t(
                          option.legs.length === 2
                            ? "1 change"
                            : `${option.legs.length - 1} changes`,
                          `${option.legs.length - 1} पटक बदल्ने`,
                        )}
                </button>
              ))}
            </div>
          )}
          <div className="trip-meta">
            <h2>
              {min(
                Math.ceil(
                  (current.arrival === null
                    ? current.rideSeconds
                    : (current.arrival - now) / 1000) / 60,
                ),
              )}{" "}
              <span>· {money(current.fare)}</span>
            </h2>
            <p role="status">
              {current.arrival !== null
                ? `${t("Reach by", "पुग्ने समय")} ${time(current.arrival)} · ${t("Estimated", "अनुमानित")}`
                : loading
                  ? t(
                      "Checking departures… Wait time is excluded.",
                      "प्रस्थान समय खोज्दैछौँ… प्रतीक्षा समय बाहेक।",
                    )
                  : t(
                      "No full live connection. Wait time is excluded.",
                      "सबै सवारीको समय उपलब्ध छैन। प्रतीक्षा समय बाहेक।",
                    )}
            </p>
          </div>
          {current.legs.map((leg, i) => (
            <div className="leg" key={`${leg.from.id}-${leg.line.route.id}`}>
              {i > 0 && (
                <div className="transfer">
                  <Route />
                  {t("Change at", "बदल्नुहोस्")} {name(leg.from)} ·{" "}
                  {t("allow 4 min", "४ मिनेट राख्नुहोस्")}
                </div>
              )}
              <button className="leg-button" type="button" onClick={() => onLeg(leg)}>
                <Badge route={leg.line.route} />
                <span className="row-text">
                  <strong>
                    {name(leg.from)} <ArrowRight /> {name(leg.to)}
                  </strong>
                  <small className="leg-direction">
                    {t("Towards", "गन्तव्य")} {name(destination(leg.line, leg.direction))}
                  </small>
                  <small>
                    {mode(leg.line.route.mode)} ·{" "}
                    {t(leg.stops === 1 ? "1 stop" : `${leg.stops} stops`, `${leg.stops} बिसौनी`)} ·{" "}
                    {min(Math.ceil(leg.rideSeconds / 60))}
                  </small>
                  {leg.departure !== null && (
                    <span className="leg-time">
                      <BusFront />
                      {i === 0 ? when((leg.departure - now) / 1000) : time(leg.departure)}
                    </span>
                  )}
                </span>
                <ChevronRight className="chevron" />
              </button>
              <div className="leg-boarding">
                <BoardingHelp stop={leg.from} line={leg.line} direction={leg.direction} />
              </div>
            </div>
          ))}
          <p className="panel-note">
            {t(
              "Times refer to stop areas. Changing sides or finding the right bay may take longer.",
              "समय बिसौनी क्षेत्रको हो। सडक पार गर्न वा चढ्ने ठाउँ भेट्न थप समय लाग्न सक्छ।",
            )}
          </p>
        </>
      ) : (
        <Empty icon={Route} title={t("No connecting route", "जोड्ने मार्ग छैन")} />
      )}
    </>
  );
}
