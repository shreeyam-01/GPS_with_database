import type { Line, Stop, TrackedVehicle } from "@aayo/transit";
import { useEffect, useState } from "react";
import { type Clock, demoAt, serverNow } from "../map/motion";
import { useLanguage } from "./language";

type Props = { line: Line; vehicle: TrackedVehicle; next: Stop; clock?: Clock };

/** Only this small readout needs a one-second clock between simulator reports. */
export function VehicleProgress({ line, vehicle, next, clock }: Props) {
  const { name, t } = useLanguage();
  const [, tick] = useState(0);
  const running = vehicle.simulated && !!clock;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const now = clock ? serverNow(clock) : vehicle.recordedAt;
  const unit = clock ? demoAt(line, vehicle, now) : vehicle;
  const { direction, distance, speed, departAt } = unit;
  let i = line.stops.indexOf(next);
  if ((distance - line.offsets[i]) * direction > 0.01 && line.stops[i + direction]) i += direction;
  const target = line.offsets[i];
  const start = line.offsets[i - direction];
  const remaining = Math.abs(target - distance);
  const progress = start === undefined ? 1 : Math.max(0, 1 - remaining / Math.abs(target - start));
  const distanceText =
    remaining < 1000 ? `${Math.round(remaining)} m` : `${(remaining / 1000).toFixed(1)} km`;
  const waiting = !speed && departAt !== undefined && departAt > now;
  return (
    <div className="ride-progress">
      <div>
        <span>
          {Math.round(speed)} km/h · {waiting ? t("At", "अहिले") : t("Next", "अर्को")}{" "}
          {name(line.stops[i])}
        </span>
        <strong>{waiting ? t("Stopped", "रोकिएको") : distanceText}</strong>
      </div>
      <div className="ride-rail" aria-hidden="true">
        <div style={{ width: `${progress * 100}%`, background: line.route.color }}>
          <span style={{ borderColor: line.route.color }} />
        </div>
      </div>
    </div>
  );
}
