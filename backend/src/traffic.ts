import type { Database } from "bun:sqlite";
import type { Direction, Line } from "@aayo/transit";

const bin = 5 * 60_000;
export const trafficRetention = 14 * 86_400_000;
type Reading = { distance: number; direction: Direction; offRoute: boolean | number };

/** Aggregate consecutive projections in the same write transaction as the new fix.
 * Exclude boarding time, ambiguous crossings, discontinuities and implausible jumps. */
export function observe(
  db: Database,
  network: string,
  line: Line,
  previous: Reading,
  next: Reading,
  recorded: number,
  elapsed: number,
) {
  const reading = sectionReading(line, previous, next, elapsed);
  if (!reading) return;
  db.query(
    `INSERT INTO traffic VALUES(?,?,?,?,?,?,?,1)
    ON CONFLICT DO UPDATE SET metres=metres+excluded.metres,
    elapsed=elapsed+excluded.elapsed, samples=samples+1`,
  ).run(
    Math.floor(recorded / bin) * bin,
    network,
    line.route.id,
    next.direction,
    reading.section,
    reading.metres,
    elapsed,
  );
}

export function sectionReading(line: Line, previous: Reading, next: Reading, elapsed: number) {
  if (
    elapsed < 1000 ||
    elapsed > 45_000 ||
    previous.offRoute ||
    next.offRoute ||
    previous.direction !== next.direction
  )
    return;
  const metres = (next.distance - previous.distance) * next.direction;
  if (metres < 0 || metres * 3600 > elapsed * 80) return;
  const start = Math.min(previous.distance, next.distance);
  const end = Math.max(previous.distance, next.distance);
  const section = line.offsets.findLastIndex((d) => d <= start);
  if (
    section < 0 ||
    section + 1 >= line.offsets.length ||
    start - line.offsets[section] <= 30 ||
    line.offsets[section + 1] - end <= 30
  )
    return;
  return { section, metres };
}

type Speed = { route: string; direction: Direction; section: number; speed: number };
export function conditions(db: Database, network: string, now: number) {
  const current = Math.floor(now / bin) * bin;
  // Unary + excludes the history index for this text comparison. SQLite
  // otherwise scans 14 days in section order just to avoid a small GROUP BY.
  const rows = db
    .query<Speed, [string, number, number]>(
      `
    SELECT route,direction,section,SUM(metres)*3600/SUM(elapsed) AS speed FROM traffic
    WHERE +network=? AND bucket BETWEEN ? AND ?
    GROUP BY route,direction,section HAVING SUM(samples)>=3 AND SUM(elapsed)>=30000`,
    )
    .all(network, current - bin, current);
  const speeds = new Map<string, Record<number, number>>();
  for (const row of rows) {
    const key = `${row.route}:${row.direction}`;
    const value = speeds.get(key) ?? {};
    value[row.section] = Math.round(row.speed * 10) / 10;
    speeds.set(key, value);
  }
  return speeds;
}
