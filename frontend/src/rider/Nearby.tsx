import { directStops, metres, type Point, type Stop } from "@aayo/transit";
import { LocateFixed, X } from "lucide-react";
import { useMemo } from "react";
import { StopRow } from "./common";
import { useLanguage } from "./language";
import { useNetwork } from "./network";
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
  location: RiderLocation;
  otherStop?: Stop;
  close: () => void;
  pick: (stop: Stop) => void;
};

export function Nearby({ location, otherStop, close, pick }: Props) {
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
              "Straight-line distances from your last location. Check the walking route and where to board.",
              "तपाईंको पछिल्लो स्थानबाट सिधा दूरी। हिँड्ने बाटो र चढ्ने ठाउँ जाँच्नुहोस्।",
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
