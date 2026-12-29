import {
  indexNetwork,
  type Network,
  project,
  type Snapshot,
  type TrackedVehicle,
} from "@aayo/transit";
import { roadService } from "../../backend/src/road-service";
import { sectionReading } from "../../backend/src/traffic";

// Static hosting has no device endpoint. Run the shared motion model locally,
// on demand, without posting a rider's position or retaining individual trails.
function start(network: Network) {
  const index = indexNetwork(network);
  const { senders } = roadService(index, 530);
  const fixes = new Map<string, TrackedVehicle>();
  type Section = { metres: number; ms: number; samples: number };
  const bins = new Map<number, Map<string, Section>>();
  function advance(now: number) {
    const bucket = Math.floor(now / 300000);
    for (const k of bins.keys()) if (k < bucket - 1) bins.delete(k);
    const bin = bins.get(bucket) ?? new Map<string, Section>();
    bins.set(bucket, bin);
    for (const unit of senders) {
      if (!unit.reading || unit.skip?.(now)) continue;
      const { line } = unit.schedule;
      const fix = unit.reading(now);
      const point: [number, number] = [fix.longitude, fix.latitude];
      const current: TrackedVehicle = {
        ...unit.vehicle,
        point,
        heading: fix.headingDegrees,
        speed: fix.speedKmph,
        recordedAt: now,
        simulated: true,
        unscheduled: true,
        ...project(line, point, fix.headingDegrees),
      };
      const last = fixes.get(current.id);
      fixes.set(current.id, current);
      if (!last) continue;
      const elapsed = now - last.recordedAt;
      const sample = sectionReading(line, last, current, elapsed);
      if (!sample) continue;
      const key = `${current.routeId}:${current.direction}:${sample.section}`;
      const row = bin.get(key) ?? { metres: 0, ms: 0, samples: 0 };
      row.metres += sample.metres;
      row.ms += elapsed;
      row.samples++;
      bin.set(key, row);
    }
  }
  let last = 0;
  return (now: number): Snapshot => {
    if (!last) last = now - 60000;
    while (now - last >= 10000) {
      last += 10000;
      advance(last);
    }
    const sums = new Map<string, Section>();
    for (const bin of bins.values())
      for (const [key, row] of bin) {
        const sum = sums.get(key) ?? { metres: 0, ms: 0, samples: 0 };
        sum.metres += row.metres;
        sum.ms += row.ms;
        sum.samples += row.samples;
        sums.set(key, sum);
      }
    const speeds = new Map<string, Record<number, number>>();
    for (const [key, row] of sums) {
      if (row.samples < 3 || row.ms < 30000) continue;
      const [route, direction, section] = key.split(":");
      const id = `${route}:${direction}`;
      const values = speeds.get(id) ?? {};
      values[Number(section)] = Math.round((row.metres * 36000) / row.ms) / 10;
      speeds.set(id, values);
    }
    const vehicles = Array.from(fixes.values(), (v) => ({
      ...v,
      traffic: speeds.get(`${v.routeId}:${v.direction}`),
    }));
    return { networkVersion: network.version, time: now, vehicles };
  };
}
let read: ReturnType<typeof start> | undefined;
let catalogue: Network | undefined;
let previous = 0;
self.onmessage = ({ data }: { data: { now: number; network?: Network } }) => {
  if (data.network) catalogue = data.network;
  if (!catalogue) throw new Error("Missing network");
  if (data.network || !read || data.now < previous || data.now - previous > 120000)
    read = start(catalogue);
  previous = data.now;
  self.postMessage(read(previous));
};
