import { bearing, directStops, type Stop } from "@aayo/transit";
import { LocateFixed, X } from "lucide-react";
import { useMemo } from "react";
import { StopRow } from "./common";
import { useLanguage } from "./language";
import { type Feed, useNetwork } from "./network";
import { Modal, Results } from "./Search";

import {
  accessMs,
  LOW_ACCURACY_METRES,
  nearbyStops,
  type RiderLocation,
  walkMinutes,
} from "./walk";

type Props = {
  feed: Feed;
  location: RiderLocation;
  otherStop?: Stop;
  close: () => void;
  pick: (stop: Stop) => void;
};

export function Nearby({ location, otherStop, close, pick, feed }: Props) {
  const { t, name, distance, compass } = useLanguage();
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
    const minutes = walkMinutes(metres);
    const axis = compass(bearing(location.point, stop.point), true);
    const walk =
      minutes === 0
        ? t("At your location", "तपाईं भएकै ठाउँमा")
        : `${metres > location.accuracy ? `${axis} · ` : ""}${t(`~${minutes} min walk`, `~${minutes} मिनेट पैदल`)}`;
    if (!otherStop || feed.unavailable || location.accuracy > LOW_ACCURACY_METRES) return walk;
    const ready = feed.now + accessMs({ minutes });
    const next = feed.board.get(stop.id)?.find((a) => {
      const ids = a.line.route.stops;
      return (
        a.at >= ready &&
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
              "Straight-line distances from your last location. Choose a stop to check the walk in Plan trip.",
              "तपाईंको पछिल्लो स्थानबाट सिधा दूरी। यात्रा योजनामा हिँड्ने बाटो हेर्न बिसौनी छान्नुहोस्।",
            )}
          </p>
          {otherStop && (
            <p>
              {t(
                "Direct rides allow 2 extra minutes to board. Check the crossing first.",
                "सिधा सवारी चढ्न २ मिनेट थपिएको छ। पहिले बाटो काट्ने ठाउँ हेर्नुहोस्।",
              )}
            </p>
          )}
          {location.accuracy > LOW_ACCURACY_METRES && (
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
