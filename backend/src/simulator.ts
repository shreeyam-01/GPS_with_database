import {
  along,
  type Direction,
  DWELL_SECONDS,
  type Line,
  SIM_STOP_EPSILON,
  type Telemetry,
  type TransitIndex,
  TURN_SECONDS,
} from "@aayo/transit";
import type { VirtualUnit } from "./fleet";

type Segment = { start: number; end: number; from: number; to: number; direction: Direction };
export type Schedule = { line: Line; segments: Segment[]; cycle: number };
export type Simulated = VirtualUnit & {
  schedule: Schedule;
  offset: number;
  reading?: (time: number) => Telemetry;
  skip?: (time: number) => boolean;
  revision?: string;
  departAt: (time: number) => number | undefined;
};
const cadence = 10_000;

/** Piecewise travel and dwell schedule; stays on the same shape on the way back. */
export function schedule(line: Line): Schedule {
  const segments: Segment[] = [];
  let t = 0;
  for (const direction of [1, -1] as const) {
    const stops = direction === 1 ? line.offsets : [...line.offsets].reverse();
    for (let i = 0; i < stops.length - 1; i++) {
      const from = stops[i];
      const to = stops[i + 1];
      const wait = i === 0 ? TURN_SECONDS : DWELL_SECONDS;
      segments.push({ start: t, end: t + wait, from, to: from, direction });
      t += wait;
      const seconds = (Math.abs(to - from) * 3.6) / line.route.speed;
      segments.push({ start: t, end: t + seconds, from, to, direction });
      t += seconds;
    }
  }
  return { line, segments, cycle: t };
}

export function simulate(index: TransitIndex, size: number): Simulated[] {
  if (!index.demo) throw new Error("Demo mode required.");
  const schedules = [...index.lines.values()].map(schedule);
  return Array.from({ length: size }, (_, i) => {
    const which = i % schedules.length;
    const line = schedules[which];
    const count = Math.ceil((size - which) / schedules.length);
    const unit = String(i + 1).padStart(4, "0");
    const simulated: Simulated = {
      vehicle: { id: `demo-${unit}`, name: `KTM ${unit}`, routeId: line.line.route.id },
      deviceId: `demo-gps-${unit}`,
      token: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, ""),
      schedule: line,
      offset: (line.cycle * (Math.floor(i / schedules.length) + 0.5)) / count,
      departAt: (time) => {
        const { segment, second } = position(simulated, time);
        return segment.from === segment.to
          ? time + Math.round((segment.end - second) * 1000)
          : undefined;
      },
    };
    return simulated;
  });
}

export function position(unit: Simulated, time: number) {
  const { segments, cycle } = unit.schedule;
  const second = (time / 1000 + unit.offset) % cycle;
  const segment = segments.find((s) => second < s.end) ?? segments[segments.length - 1];
  return { segment, second };
}

export function sample(unit: Simulated, time: number): Telemetry {
  const {
    schedule: { line },
    deviceId,
  } = unit;
  const { segment, second } = position(unit, time);
  const fraction = (second - segment.start) / (segment.end - segment.start);
  // A moving sample must remain inside its leg after rounding the GPS
  // coordinates and projected distance. Otherwise a bus about to arrive
  // can look like it just left, skipping the dwell in both ETA and motion.
  const length = Math.abs(segment.to - segment.from);
  const margin = 2 * SIM_STOP_EPSILON;
  const progress = length ? Math.max(margin, Math.min(length - margin, fraction * length)) : 0;
  const distance = segment.from + segment.direction * progress;
  const { point, heading } = along(line, distance);
  return {
    deviceId,
    longitude: Number(point[0].toFixed(8)),
    latitude: Number(point[1].toFixed(8)),
    recordedAt: new Date(time).toISOString(),
    speedKmph: segment.from === segment.to ? 0 : line.route.speed,
    headingDegrees: Math.round(heading + (segment.direction === -1 ? 180 : 0)) % 360,
  };
}

export type ClientTLS = { cert: string; key: string; ca?: string };
export async function transmit(url: string, unit: Simulated, time = Date.now(), tls?: ClientTLS) {
  const response = await fetch(`${url}/api/telemetry`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${unit.token}`,
      ...(unit.revision && { "If-Match": `"${unit.revision}"` }),
    },
    body: JSON.stringify(unit.reading ? unit.reading(time) : sample(unit, time)),
    // Demo reports always go to this process, even on a PC with HTTP_PROXY.
    proxy: false,
    verbose: false,
    redirect: "error",
    tls,
    signal: AbortSignal.timeout(4000),
  });
  if (response.status === 422 && unit.revision) {
    // Managed receivers intentionally inject weak readings and rare spikes.
    // The operator sees those diagnostics separately from delivery failures.
    const { code } = (await response.json()) as { code?: string };
    if (code === "accuracy" || code === "jump") return;
  } else await response.arrayBuffer();
  if (response.status !== 202) throw new Error(`Telemetry rejected (${response.status})`);
}

export type Publish = (unit: Simulated, time: number) => Promise<void>;

/** Warm the fleet once, then stagger requests. Drop missed ticks instead of queuing work. */
export async function runSimulator(
  url: string,
  units: Simulated[],
  publish: Publish = (unit, time) => transmit(url, unit, time),
) {
  const batchSize = 24;
  for (let i = 0; i < units.length; i += batchSize) {
    await Promise.all(units.slice(i, i + batchSize).map((u) => publish(u, Date.now())));
  }
  return stagger(url, units, publish).stop;
}

export function stagger(
  url: string,
  units: Simulated[],
  publish: Publish = (unit, time) => transmit(url, unit, time),
) {
  const groups = 50;
  const buckets = Array.from({ length: groups }, () => [] as Simulated[]);
  function replace(next: Simulated[]) {
    for (const group of buckets) group.length = 0;
    for (const [i, unit] of next.entries()) buckets[i % groups].push(unit);
  }
  replace(units);
  let bucket = 0;
  let failed = 0;
  const tick = async () => {
    // Each group repeats after 10s. Its 4s request deadline bounds overlap
    // without making a slow radio hold up every other device.
    const time = Date.now();
    const due = buckets[bucket];
    bucket = (bucket + 1) % groups;
    if (bucket === 0 && failed > 0) {
      console.warn(`${failed} GPS reports failed in this cycle.`);
      failed = 0;
    }
    const results = await Promise.allSettled(
      due.filter((u) => !u.skip?.(time)).map((u) => publish(u, time)),
    );
    failed += results.filter((result) => result.status === "rejected").length;
  };
  // Two ticks ensure the initial samples clear the device rate limit.
  let timer: ReturnType<typeof setInterval> | undefined;
  const start = setTimeout(() => {
    timer = setInterval(() => {
      void tick().catch(() => console.warn("Could not schedule GPS reports."));
    }, cadence / groups);
  }, cadence / groups);
  return {
    replace,
    stop() {
      clearTimeout(start);
      clearInterval(timer);
    },
  };
}
