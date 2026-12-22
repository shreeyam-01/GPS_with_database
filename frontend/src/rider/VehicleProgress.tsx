import { type Line, SIM_STOP_EPSILON, type Stop, type TrackedVehicle } from "@aayo/transit";
import { useEffect, useState } from "react";
import { type Clock, serverNow } from "../clock";
import { demoAt } from "../map/motion";
import { useLanguage } from "./language";

type Props = { line: Line; vehicle: TrackedVehicle; next: Stop; clock?: Clock };

/** Only this small readout needs a one-second clock between simulator reports. */
export function VehicleProgress({ line, vehicle, next, clock }: Props) {
  const { name, t, distance: formatDistance } = useLanguage();
  const [, tick] = useState(0);
  const running = vehicle.simulated && !vehicle.unscheduled && !!clock;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const now = clock ? serverNow(clock) : vehicle.recordedAt;
  const unit = clock ? demoAt(line, vehicle, now) : vehicle;
  const { direction, distance, speed, departAt } = unit;
  // The forecast owns the stop choice. A GPS fix just beyond the pin can
  // still be within the boarding radius, in either direction.
  const i = line.stops.indexOf(next);
  const target = line.offsets[i];
  const start = line.offsets[i - direction];
  const remaining = Math.max(0, (target - distance) * direction);
  const progress = start === undefined ? 1 : Math.max(0, 1 - remaining / Math.abs(target - start));
  const waiting =
    !speed &&
    departAt !== undefined &&
    departAt > now &&
    Math.abs(target - distance) <= SIM_STOP_EPSILON;
  return (
    <div className="ride-progress">
      <div>
        <span>
          {Math.round(speed)} km/h · {waiting ? t("At", "अहिले") : t("Next", "अर्को")} {name(next)}
        </span>
        <strong>{waiting ? t("Stopped", "रोकिएको") : formatDistance(remaining)}</strong>
      </div>
      <div className="ride-rail" aria-hidden="true">
        <div style={{ width: `${progress * 100}%`, background: line.route.color }}>
          <span style={{ borderColor: line.route.color }} />
        </div>
      </div>
    </div>
  );
}
