import { along, type Telemetry, type TransitIndex } from "@aayo/transit";
import type { VirtualUnit } from "./fleet";
import { position, type Simulated, simulate } from "./simulator";

/** Nearby vehicles encounter the same slowly varying road pressure. Local time is NPT. */
export function pace(lon: number, lat: number, time: number, direction: number) {
  const hour = (time / 3_600_000 + 5.75) % 24;
  const peak = Math.max(0, 1 - Math.min(Math.abs(hour - 9), Math.abs(hour - 17.5)) / 2.5);
  const wave = Math.sin(lon * 161 + lat * 123 + time / 480_000 + direction * 0.5);
  const central = Math.max(0, 1 - Math.hypot(lon - 85.32, lat - 27.7) * 9);
  return Math.max(
    0.15,
    1.19 - (0.55 + 0.25 * central) * Math.max(0, wave) - peak * (0.19 + 0.28 * central),
  );
}

/** Start evenly spaced, then advance by elapsed time, including missed transmissions.
 * A one-second integration step bounds acceleration and braking at a stop. */
export function driver(
  unit: Simulated,
  seed: number,
  resume?: { distance: number; direction: 1 | -1; recorded: number },
) {
  const { line, segments } = unit.schedule;
  let last: number | undefined;
  let index = 0;
  let distance = 0;
  let speed = 0;
  let wait = 0;
  const style = 0.91 + ((seed * 37) % 19) / 100;
  const dwell = (i: number, t: number) =>
    (segments[i].end - segments[i].start) *
    (0.7 + ((seed * 13 + i * 17 + Math.floor(t / 60_000)) % 80) / 100);
  if (resume) {
    const { direction, distance: metres } = resume;
    const leg = segments.findIndex(
      (s) =>
        s.direction === direction &&
        (metres - s.from) * direction >= 0 &&
        (s.to - metres) * direction >= 0 &&
        s.from !== s.to,
    );
    if (leg >= 0) {
      distance = metres;
      index = leg;
      last = resume.recorded;
    }
  }
  return (time: number): Telemetry => {
    // A long pause parks the vehicle. Never jump to an unrelated point in
    // the repeating schedule when a suspended sender comes back online.
    if (last !== undefined && time - last > 300_000) last = time;
    if (last === undefined || time < last) {
      const { segment, second } = position(unit, time);
      index = segments.indexOf(segment);
      const fraction = (second - segment.start) / (segment.end - segment.start);
      distance = segment.from + (segment.to - segment.from) * fraction;
      wait = segment.from === segment.to ? dwell(index, time) * (1 - fraction) : 0;
      speed = 0;
      last = time;
      if (!wait) {
        const { point } = along(line, distance);
        speed = (line.route.speed * style * pace(...point, time, segment.direction)) / 3.6;
      }
    }
    while (last < time) {
      const step = Math.min(1, (time - last) / 1000);
      last = Math.min(time, last + step * 1000);
      if (wait > 0) {
        wait -= step;
        if (wait <= 0) index++;
        continue;
      }
      const segment = segments[index];
      const { point } = along(line, distance);
      const remaining = Math.abs(segment.to - distance);
      const target = Math.min(
        Math.sqrt(2.4 * remaining),
        (line.route.speed * style * pace(...point, last, segment.direction)) / 3.6,
      );
      speed = Math.max(speed - 1.5 * step, Math.min(target, speed + step));
      if (remaining <= speed * step + 0.05) {
        distance = segment.to;
        speed = 0;
        index = (index + 1) % segments.length;
        wait = dwell(index, last);
      } else distance += segment.direction * step * speed;
    }
    const { point, heading } = along(line, distance);
    return {
      deviceId: unit.deviceId,
      recordedAt: new Date(time).toISOString(),
      longitude: point[0],
      latitude: point[1],
      speedKmph: Math.round(speed * 36) / 10,
      headingDegrees: Math.round(heading + (segments[index].direction === 1 ? 0 : 180)) % 360,
    };
  };
}

/** Local receiver imperfections. A hole in the radio link does not stop the vehicle.
 * Keep failures infrequent and stagger them independently of the route. */
export function receiver(unit: Simulated, seed: number, resume?: Parameters<typeof driver>[2]) {
  const drive = driver(unit, seed, resume);
  const tick = (time: number) => Math.floor(time / 10000) + seed * 53;
  let previous: Telemetry | undefined;
  unit.skip = (time) => !!previous && (tick(time) % 360 < 5 || tick(time) % 127 === 10);
  unit.reading = (time) => {
    const i = tick(time);
    // Model a lost acknowledgement and a delayed transmission without
    // redating a retry or allowing an older reading to move the driver back.
    const elapsed = previous && time - Date.parse(previous.recordedAt);
    if (previous && elapsed && elapsed <= 20000 && i % 257 === 47) return previous;
    const delay = elapsed && elapsed > 5000 && i % 83 === 19 ? 4000 : 0;
    const fix = drive(time - delay);
    const accuracyM = previous && i % 241 === 80 ? 65 : 4 + ((i * 23) % 8);
    const drift =
      elapsed && elapsed < 20000 && i % 1081 === 95 ? 850 : fix.speedKmph ? accuracyM * 0.45 : 0;
    previous = {
      ...fix,
      accuracyM,
      longitude: fix.longitude + (drift * Math.cos(i)) / 98500,
      latitude: fix.latitude + (drift * Math.sin(i)) / 111200,
    };
    return previous;
  };
}

export function roadService(
  network: TransitIndex,
  size: number,
  percent?: number,
  scheduled = false,
  gaps = true,
) {
  const units = simulate(network, size);
  const senders: Simulated[] = [];
  const registered: VirtualUnit[] = [];
  const n = network.lines.size;
  for (const [i, unit] of units.entries()) {
    const route = i % n;
    const share = percent ?? (scheduled ? 100 : [100, 60, 35, 80, 0, 55][route % 6]);
    const rank = Math.floor(i / n);
    const untracked = Math.ceil((rank * share) / 100) === Math.ceil(((rank + 1) * share) / 100);
    registered.push({ ...unit, untracked, departAt: scheduled ? unit.departAt : undefined });
    if (untracked) continue;
    if (!scheduled) {
      unit.reading = driver(unit, i);
      // A 50-second radio gap rotates through the fleet about once an hour.
      if (gaps) unit.skip = (t) => (Math.floor(t / 10_000) + i * 53) % 360 < 5;
    }
    senders.push(unit);
  }
  return { registered, senders };
}
