import { bearing, directStops, metres, type Point, type Stop } from "@aayo/transit";
import { LocateFixed, X } from "lucide-react";
import { useMemo } from "react";
import { StopRow } from "./common";
import { useLanguage } from "./language";
import { type Feed, useNetwork } from "./network";
import { Modal, Results } from "./Search";

export type RiderLocation = { point: Point; accuracy: number };

/** Keep the rider's coordinates and all distance comparisons in this tab. */
export function nearbyStops(stops: Stop[], point: Point) {
  return stops
    .map((stop) => ({ stop, distance: metres(point, stop.point) }))
    .filter((entry) => entry.distance <= 5000)
    .sort((a, b) => a.distance - b.distance);
}

type Props = {
  feed: Feed;
  location: RiderLocation;
  otherStop?: Stop;
  close: () => void;
  pick: (stop: Stop) => void;
};

export function Nearby({ location, otherStop, close, pick, feed }: Props) {
  const { t, name, distance } = useLanguage();
  const { index, network } = useNetwork();
  const title = t("Nearby stops", "नजिकका बिसौनी");
  const stops = useMemo(
    () => nearbyStops(network.stops, location.point).filter(({ stop }) => stop !== otherStop),
    [network.stops, location, otherStop],
  );
  const direct = useMemo(
    () => (otherStop ? directStops(index, otherStop.id) : undefined),
    [index, otherStop],
  );
  function access(stop: Stop, metres: number) {
    const minutes = Math.max(1, Math.ceil(metres / 70));
    const compass = t(
      "N NE E SE S SW W NW",
      "उत्तर उत्तरपूर्व पूर्व दक्षिणपूर्व दक्षिण दक्षिणपश्चिम पश्चिम उत्तरपश्चिम",
    ).split(" ");
    const axis = compass[Math.round(bearing(location.point, stop.point) / 45) % 8];
    const walk = `${metres > location.accuracy ? `${axis} · ` : ""}${t(`~${minutes} min walk`, `~${minutes} मिनेट पैदल`)}`;
    if (!otherStop || feed.unavailable || location.accuracy > 250) return walk;
    const next = feed.board.get(stop.id)?.find((a) => {
      const ids = a.line.route.stops;
      return (
        a.at >= feed.now + (minutes + 2) * 60_000 &&
        ids.includes(otherStop.id) &&
        (ids.indexOf(otherStop.id) - ids.indexOf(stop.id)) * a.direction > 0
      );
    });
    return next
      ? `${walk} · ${next.vehicle.name} ${t(`in ${Math.ceil((next.at - feed.now) / 60000)} min`, `${Math.ceil((next.at - feed.now) / 60000)} मिनेटमा`)}`
      : walk;
  }
  return (
    <Modal label={title} close={close}>
      <div className="modal-head">
        <LocateFixed />
        <h2 className="flex-1 font-semibold">{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label={t("Close", "बन्द गर्नुहोस्")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="modal-scroll">
        <div className="nearby-details">
          {otherStop && <h3>{t(`Going to ${name(otherStop)}`, `गन्तव्य: ${name(otherStop)}`)}</h3>}
          <p>
            {t(
              "Straight-line distances from your last location. Check the walking route and where to board. The blue dot is your last location. Arrows show vehicles.",
              "तपाईंको पछिल्लो स्थानबाट सिधा दूरी। हिँड्ने बाटो र चढ्ने ठाउँ जाँच्नुहोस्। निलो थोप्लो तपाईंको पछिल्लो स्थान हो। तीरले सवारी देखाउँछ।",
            )}
          </p>
          <p>
            {t(
              "Walking times assume a straight path at 70 m/min. Listed direct rides allow two extra minutes. Check crossings and the boarding side.",
              "पैदल समय सिधा बाटोमा प्रतिमिनेट ७० मिटरका दरले हो। देखाइएका सिधा सवारीका लागि दुई मिनेट थपिएको छ। बाटो काट्ने ठाउँ र चढ्ने दिशा जाँच्नुहोस्।",
            )}
          </p>
          {location.accuracy > 250 && (
            <p className="mt-2 font-semibold">
              {t(
                `Your location is approximate (within ${distance(location.accuracy)}).`,
                `तपाईंको स्थान अनुमानित हो (${distance(location.accuracy)} भित्र)।`,
              )}
            </p>
          )}
        </div>
        <h3 className="section-label">
          {stops.length
            ? t("Within 5 km · closest first", "५ किमिभित्र · नजिकबाट सुरु")
            : t("No other stop within 5 km", "५ किमिभित्र अर्को बिसौनी छैन")}
        </h3>
        <Results
          items={stops}
          continuous
          more={t("Show more stops", "थप बिसौनी हेर्नुहोस्")}
          render={({ stop, distance }) => (
            <StopRow
              key={stop.id}
              stop={stop}
              distance={distance}
              access={access(stop, distance)}
              lines={index.serving.get(stop.id)}
              direct={direct && (direct.get(stop.id) ?? [])}
              onSelect={() => pick(stop)}
            />
          )}
        />
      </div>
    </Modal>
  );
}
