import {
  BOARDING_RADIUS,
  type Line,
  SIM_STOP_EPSILON,
  type Stop,
  scheduledUnit,
  type TrackedVehicle,
} from "@aayo/transit";
import { useEffect, useState } from "react";
import { type Clock, serverNow } from "../clock";
import { demoAt } from "../map/motion";
import { useLanguage } from "./language";

type Props = { line: Line; vehicle: TrackedVehicle; next: Stop; clock?: Clock };

// Keep one-second updates local to the readouts, independent of network latency.
function useSeconds(clock?: Clock) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!clock) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) tick((n) => n + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [clock]);
  return clock && serverNow(clock);
}

export function ReportAge({ clock, recordedAt }: { clock?: Clock; recordedAt: number }) {
  const { t } = useLanguage();
  const now = useSeconds(clock);
  const seconds = Math.max(0, Math.floor(((now ?? recordedAt) - recordedAt) / 1000));
  return t(`${seconds}s ago`, `${seconds} सेकेन्ड अघि`);
}

export function VehicleProgress({ line, vehicle, next, clock }: Props) {
  const { name, t, distance: formatDistance } = useLanguage();
  const now = useSeconds(scheduledUnit(vehicle) ? clock : undefined) ?? vehicle.recordedAt;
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
  // A stationary GPS report can be a queue, a platform or a noisy reading.
  // Only a scheduled dwell establishes that the vehicle is at the stop.
  const stoppedNearby =
    !scheduledUnit(vehicle) && speed === 0 && Math.abs(target - distance) <= BOARDING_RADIUS;
  const position = waiting
    ? t("At", "अहिले")
    : stoppedNearby
      ? t("Near", "नजिकै")
      : t("Next", "अर्को");
  return (
    <div className="ride-progress">
      <div>
        <span>
          {Math.round(speed)} km/h · {position} {name(next)}
        </span>
        <strong>
          {waiting || stoppedNearby ? t("Stopped", "रोकिएको") : formatDistance(remaining)}
        </strong>
      </div>
      <div className="ride-rail" aria-hidden="true">
        <div style={{ width: `${progress * 100}%`, background: line.route.color }}>
          <span style={{ borderColor: line.route.color }} />
        </div>
      </div>
    </div>
  );
}
