import {
  type Arrival,
  type DirectRoute,
  destination,
  type Journey,
  type Leg,
  metres,
  type Stop,
} from "@aayo/transit";
import {
  ArrowDownUp,
  ArrowLeftRight,
  ArrowRight,
  BusFront,
  ChevronRight,
  Footprints,
  MapPin,
  Route,
  X,
} from "lucide-react";
import { useRef } from "react";
import { pageLink } from "../site";
import { BoardingHelp } from "./BoardingHelp";
import { Badge, Empty, RidesFromHere } from "./common";
import { DirectRides, FirstRides } from "./DirectRides";
import { SaveJourney } from "./Journeys";
import { useLanguage } from "./language";
import { type Feed, useDepartureTimer } from "./network";
import { PlanStops } from "./PlanStops";
import type { Walk } from "./walk";

type Props = {
  start?: Walk;
  finish?: Walk;
  pin: (target: "from" | "to") => void;
  from?: Stop;
  to?: Stop;
  feed: Feed;
  choose: (field: "from" | "to") => void;
  pick: (stop: Stop, direct: boolean) => void;
  pickMap?: () => void;
  locate: () => void;
  update: (from?: Stop, to?: Stop, option?: number) => void;
  options: Journey[];
  direct: DirectRoute[];
  toChange?: DirectRoute[];
  active: number;
  onLeg: (leg: Leg) => void;
  onRide: (entry: Arrival) => void;
  onContinue: (stop: Stop) => void;
};

export function Planner({
  start,
  finish,
  pin,
  from,
  to,
  feed,
  choose,
  pick,
  pickMap,
  locate,
  update,
  options,
  direct,
  toChange,
  active,
  onLeg,
  onRide,
  onContinue,
}: Props) {
  const { t, name, changeAt, mode, time, min, money, when, distance } = useLanguage();
  const { loading, now, board } = feed;
  const arrivalWalk = (finish?.minutes ?? 0) * 60000;
  const onFoot =
    from && to && from === to && (start || finish)
      ? metres(start?.point ?? from.point, finish?.point ?? to.point)
      : undefined;
  function walking(value: Walk, end: boolean) {
    return (
      <button type="button" onClick={() => pin(end ? "to" : "from")}>
        <Footprints />
        <span>
          {end
            ? t(`Walk from ${name(value.stop)}`, `${name(value.stop)} बाट पैदल`)
            : t(`Walk to ${name(value.stop)}`, `${name(value.stop)} सम्म पैदल`)}{" "}
          · {distance(value.metres)} · ~{min(value.minutes)}
        </span>
      </button>
    );
  }
  const summary = useRef<HTMLDivElement>(null);
  useDepartureTimer(feed, from && to ? board.get(from.id)?.[0]?.at : undefined);
  const current = options[active];
  const single = current?.legs.length === 1 ? current.legs[0] : undefined;
  const bestRide =
    single &&
    direct
      .find((route) => route.line === single.line)
      ?.rides.find((ride) => ride.entry.vehicle.id === single.vehicleId);
  const changes = (n: number) => t(n === 1 ? "1 change" : `${n} changes`, `${n} पटक बदल्ने`);
  const services = single
    ? [
        ...direct.filter((r) => r.line === single.line),
        ...direct.filter((r) => r.line !== single.line),
      ]
    : [];
  function departure(leg: Leg) {
    if (leg.departure === null) return null;
    const entry = board
      .get(leg.from.id)
      ?.find((a) => a.vehicle.id === leg.vehicleId && a.direction === leg.direction);
    return (
      <span className="leg-time">
        <BusFront />
        {entry && `${entry.vehicle.name} · `}
        {leg === current.legs[0] ? when((leg.departure - now) / 1000) : time(leg.departure)}
        {entry &&
          (entry.afterTurn || leg.departure > entry.at) &&
          ` · ${t("After turnaround", "फर्केपछि")}`}
      </span>
    );
  }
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
      {(start || finish) && (
        <div className="walk-summary">
          {start && walking(start, false)}
          {from && to && current && (
            <strong>
              {current.legs.map((l) => l.line.route.code).join(" → ")} ·{" "}
              {min(Math.ceil(current.rideSeconds / 60))} {t("on route", "मार्गमा")}
            </strong>
          )}
          {finish && walking(finish, true)}
          <p>
            {start &&
              onFoot === undefined &&
              t("Allow two extra minutes to board. ", "चढ्न दुई मिनेट थप राख्नुहोस्। ")}
            {t(
              "Straight-line estimates. Check crossings. Only stops are saved.",
              "सिधा दूरीको अनुमान। बाटो काट्ने ठाउँ जाँच्नुहोस्। बिसौनी मात्र सुरक्षित हुन्छन्।",
            )}
          </p>
        </div>
      )}
      {(!from || !to) && (
        <button type="button" className="quiet mx-4" onClick={() => pin(from ? "to" : "from")}>
          <MapPin />
          {from
            ? t("Pin your destination", "गन्तव्य छान्नुहोस्")
            : t("Pin your starting point", "सुरु गर्ने ठाउँ छान्नुहोस्")}
        </button>
      )}
      {!from || !to ? (
        <PlanStops
          key={`${from?.id}:${to?.id}`}
          from={from}
          to={to}
          locate={locate}
          pick={pick}
          pickMap={pickMap}
        />
      ) : from.id === to.id ? (
        <Empty
          icon={Route}
          title={
            start || finish
              ? t("Same stop · no ride needed", "एउटै बिसौनी · सवारी चाहिँदैन")
              : t("You’re already there", "तपाईं पुग्नुभएको छ")
          }
        >
          {onFoot === undefined
            ? t("Choose a different destination.", "अर्को गन्तव्य छान्नुहोस्।")
            : t(
                `Between your points: ${distance(onFoot)} · ~${Math.ceil(onFoot / 70)} min on foot. Check the walking route.`,
                `दुई ठाउँबीच ${distance(onFoot)} · पैदल करिब ${Math.ceil(onFoot / 70)} मिनेट। हिँड्ने बाटो जाँच्नुहोस्।`,
              )}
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
                  {option.legs.length === 1
                    ? t(`Direct (${direct.length})`, `सिधा (${direct.length})`)
                    : changes(option.legs.length - 1)}
                  {i === 0 && option.arrival !== null && ` · ${t("Fastest", "छिटो")}`}
                </button>
              ))}
            </div>
          )}
          <div className="trip-meta" ref={summary} tabIndex={-1}>
            <h2>
              {current.arrival !== null && `${t("Total", "जम्मा")} `}
              {min(
                Math.ceil(
                  (current.arrival === null
                    ? current.rideSeconds + (start?.minutes ?? 0) * 60
                    : (current.arrival - now) / 1000) /
                    60 +
                    arrivalWalk / 60000,
                ),
              )}{" "}
              <span>· {money(current.fare)}</span>
            </h2>
            <p role="status">
              {!!toChange?.[0]?.rides.length &&
                `${current.legs.map((leg) => leg.line.route.code).join(" → ")} · `}
              {single && `${single.line.route.code} · `}
              {bestRide && `${bestRide.entry.vehicle.name} · `}
              {current.arrival !== null
                ? `${t("Reach by", "पुग्ने समय")} ${time(current.arrival + arrivalWalk)} · ${t("Estimated", "अनुमानित")}`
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
          <div className="guide-links">
            <SaveJourney from={from} to={to} />
            <a href={pageLink("/fares")}>{t("Fare rules & discounts", "भाडा र छुट")}</a>
          </div>
          <FirstRides
            key={`${from.id}:${to.id}`}
            from={from}
            services={toChange}
            timed={current.arrival !== null}
            summary={summary}
            feed={feed}
            onLeg={onLeg}
          />
          {single ? (
            <>
              <h2 className="section-label">
                {t(
                  direct.length === 1 ? "1 direct route" : `${direct.length} direct routes`,
                  `${direct.length} सिधा मार्ग`,
                )}
              </h2>
              {services.map((service) => (
                <DirectRides
                  key={`${service.from.id}:${service.to.id}:${service.line.route.id}`}
                  service={service}
                  recommended={service.line === single.line ? single : undefined}
                  onRide={onRide}
                  onLine={onLeg}
                  now={now}
                  loading={loading}
                />
              ))}
            </>
          ) : (
            <>
              <h2 className="section-label">
                {!direct.length && `${t("No direct ride", "सिधा सवारी छैन")} · `}
                {changes(current.legs.length - 1)}
              </h2>
              {current.legs.map((leg, i) => (
                <div className="leg" key={`${leg.from.id}-${leg.line.route.id}`}>
                  {i > 0 && (
                    <div className="transfer-row">
                      <span className="transfer">
                        <ArrowLeftRight />
                        {changeAt(leg.from)} · {t("allow 4 min", "४ मिनेट राख्नुहोस्")}
                      </span>
                      <RidesFromHere stop={leg.from} select={onContinue} />
                    </div>
                  )}
                  <button className="leg-button" type="button" onClick={() => onLeg(leg)}>
                    <Badge route={leg.line.route} />
                    <span className="row-text">
                      <strong aria-hidden="true">
                        {name(leg.from)} <ArrowRight /> {name(leg.to)}
                      </strong>
                      <span className="sr-only">
                        {t(
                          `${leg.from.name} to ${leg.to.name}`,
                          `${leg.from.nameNe}देखि ${leg.to.nameNe}सम्म`,
                        )}
                      </span>
                      <small className="leg-direction">
                        {t("Towards", "गन्तव्य")} {name(destination(leg.line, leg.direction))}
                      </small>
                      <small>
                        {mode(leg.line.route.mode)} ·{" "}
                        {t(
                          leg.stops === 1 ? "1 stop" : `${leg.stops} stops`,
                          `${leg.stops} बिसौनी`,
                        )}{" "}
                        · {min(Math.ceil(leg.rideSeconds / 60))}
                      </small>
                      {departure(leg)}
                    </span>
                    <ChevronRight className="chevron" />
                  </button>
                  <div className="leg-boarding">
                    <BoardingHelp stop={leg.from} line={leg.line} direction={leg.direction} />
                  </div>
                </div>
              ))}
            </>
          )}
          <p className="panel-note">
            {single
              ? t(
                  "Check the destination sign. The map shows approaching vehicles. Tap any departure for its position and stops.",
                  "गन्तव्यको बोर्ड हेर्नुहोस्। नक्सामा आउँदै गरेका सवारी देखिन्छन्। स्थान र बिसौनी हेर्न प्रस्थान समय थिच्नुहोस्।",
                )
              : toChange
                ? t(
                    "The map shows approaching vehicles to the first change. Check onward service before boarding.",
                    "नक्सामा पहिलो पटक सवारी बदल्ने बिसौनीसम्म जाने सवारी देखिन्छन्। चढ्नुअघि अर्को सवारी पक्का गर्नुहोस्।",
                  )
                : t(
                    "The map shows approaching vehicles you can catch. Tap a change to see the next ride. Allow extra time to cross the road or find the right bay.",
                    "नक्सामा चढ्न मिल्ने सवारी देखिन्छन्। अर्को सवारी हेर्न बदल्ने बिसौनी थिच्नुहोस्। सडक पार गर्न वा चढ्ने ठाउँ भेट्न थप समय राख्नुहोस्।",
                  )}
          </p>
        </>
      ) : (
        <Empty icon={Route} title={t("No connecting route", "जोड्ने मार्ग छैन")} />
      )}
    </>
  );
}
