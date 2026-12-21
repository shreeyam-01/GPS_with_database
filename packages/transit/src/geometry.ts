import type { Direction, Network, Point, Route, Stop } from "./types";

// Local tangent plane at 27.7° N, for the Greater Kathmandu service area.
export const METRES_X = 98_630;
export const METRES_Y = 110_820;

export function metres(a: Point, b: Point) {
  return Math.hypot((a[0] - b[0]) * METRES_X, (a[1] - b[1]) * METRES_Y);
}

export function interpolate(a: Point, b: Point, fraction: number): Point {
  return [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
}

export function bearing(a: Point, b: Point) {
  return (
    (360 + (Math.atan2((b[0] - a[0]) * METRES_X, (b[1] - a[1]) * METRES_Y) * 180) / Math.PI) % 360
  );
}

export type Line = {
  route: Route;
  stops: Stop[];
  /** Cumulative distance at each shape vertex and at each boarding stop. */
  vertices: number[];
  offsets: number[];
  length: number;
};

export function indexNetwork(
  network: Omit<Network, "source" | "version"> & Partial<Pick<Network, "source" | "version">>,
) {
  const stops = new Map(network.stops.map((s) => [s.id, s]));
  const lines = new Map<string, Line>();
  const serving = new Map<string, Line[]>();
  for (const route of network.routes) {
    const vertices = [0];
    const offsets: number[] = [];
    const ordered = route.stops.map((id) => {
      const stop = stops.get(id);
      if (!stop) throw new Error(`Unknown stop ${id} on ${route.id}`);
      return stop;
    });
    for (const [i, point] of route.shape.entries()) {
      if (i) {
        const segment = metres(route.shape[i - 1], point);
        if (!segment) throw new Error(`Empty segment on ${route.id}`);
        vertices.push(vertices[i - 1] + segment);
      }
      const stop = ordered[offsets.length];
      if (stop && metres(point, stop.point) < 0.01) offsets.push(vertices[i]);
    }
    const length = vertices[vertices.length - 1];
    if (
      offsets.length < 2 ||
      offsets.length !== ordered.length ||
      offsets[0] !== 0 ||
      offsets.at(-1) !== length
    ) {
      throw new Error(`Shape must visit each stop in order on ${route.id}`);
    }
    const line = { route, stops: ordered, vertices, offsets, length };
    lines.set(route.id, line);
    for (const id of route.stops) {
      const list = serving.get(id) ?? [];
      list.push(line);
      serving.set(id, list);
    }
  }
  return { source: "pilot" as const, version: "", ...network, stops, lines, serving };
}

export type TransitIndex = ReturnType<typeof indexNetwork>;

export function destination(line: Line, direction: Direction) {
  return line.stops[direction === 1 ? line.stops.length - 1 : 0];
}

/** A shared interchange can have different bays for each service and direction. */
export function boardingAt(line: Line, stopId: string, direction: Direction) {
  const i = line.route.stops.indexOf(stopId);
  const next = line.stops[i + direction];
  if (i === -1 || !next) return;
  const guide = line.route.boarding?.find((b) => b.stopId === stopId && b.direction === direction);
  return { next, guide, end: destination(line, direction) };
}

/** Location and forward bearing at a given route distance. */
export function along(line: Line, distance: number) {
  const { vertices, route, length } = line;
  const at = Math.max(0, Math.min(length, distance));
  let start = 0;
  let end = vertices.length - 1;
  while (end - start > 1) {
    const mid = Math.floor((start + end) / 2);
    if (vertices[mid] <= at) start = mid;
    else end = mid;
  }
  const a = route.shape[start];
  const b = route.shape[end];
  const fraction = (at - vertices[start]) / (vertices[end] - vertices[start]);
  return { point: interpolate(a, b, fraction), heading: bearing(a, b) };
}

const millimetre = 0.001;
// Allow one millimetre at the boundary for coordinate rounding.
const uncertainty = 30 + millimetre;
export const ROUTE_TOLERANCE_M = 60 + millimetre;
// Keep both course limits inclusive when converting wrapped bearings to cosines.
const alignmentTolerance = 1e-12;

type Search = { reachable: (distance: number) => boolean; byHeading: boolean };

function matchSegment(line: Line, point: Point, heading: number, search?: Search) {
  let bestSquared = Number.POSITIVE_INFINITY;
  const tie = millimetre ** 2;
  let distance = 0;
  let alignment = 0;
  let direction: Direction = 1;
  const { shape } = line.route;
  for (let i = 1; i < shape.length; i++) {
    const a = shape[i - 1];
    const b = shape[i];
    const x = (point[0] - a[0]) * METRES_X;
    const y = (point[1] - a[1]) * METRES_Y;
    const dx = (b[0] - a[0]) * METRES_X;
    const dy = (b[1] - a[1]) * METRES_Y;
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy)));
    const squared = (x - t * dx) ** 2 + (y - t * dy) ** 2;
    if (search && squared > uncertainty ** 2) continue;
    if (!search?.byHeading && squared > bestSquared + tie) continue;
    const at = line.vertices[i - 1] + t * (line.vertices[i] - line.vertices[i - 1]);
    if (search && !search.reachable(at)) continue;
    const cosine = Math.cos(((heading - bearing(a, b)) * Math.PI) / 180);
    const fit = Math.abs(cosine);
    if (search?.byHeading) {
      // A nearby bend can fit either a continuation or a genuine reversal.
      // Compare both directions and require a course within 45°.
      if (
        fit < Math.SQRT1_2 - alignmentTolerance ||
        fit < alignment ||
        (fit === alignment && squared >= bestSquared)
      )
        continue;
    } else {
      // A rounded heading can favour the far side of a shallow bend.
      // Prefer alignment only for a tie within 1 mm², e.g. at a vertex.
      if (Math.abs(squared - bestSquared) < tie && fit < alignment) continue;
    }
    bestSquared = squared;
    distance = at;
    alignment = fit;
    direction = cosine >= 0 ? 1 : -1;
  }
  return { distance, direction, squared: bestSquared, alignment };
}

export type Continuity = {
  point: Point;
  distance: number;
  direction: Direction;
  /** Travel in metres at the higher of nominal and observed speeds since the last fix. */
  travel: number;
  /** The new report is too slow for a reliable bearing. */
  stopped: boolean;
  /** The previous fix was off route. A gap breaks the pair, not the pause. */
  recovery?: { heading: number; moving: boolean; fresh: boolean };
};

// A diversion can cross the route in the opposite direction. Wait for two
// nearby readings and forward progress. Ignore a parked vehicle's course.
function canResume(line: Line, prior: Continuity, match: ReturnType<typeof matchSegment>) {
  const previous = prior.recovery;
  if (!previous?.fresh || prior.stopped) return false;
  const progress = (match.distance - prior.distance) * match.direction;
  if (progress <= millimetre || progress > prior.travel + 2 * uncertainty) return false;
  const returnAlignment = Math.cos(Math.PI / 6) - alignmentTolerance; // 30°
  if (match.alignment < returnAlignment) return false;
  const last = matchSegment(line, prior.point, previous.heading);
  return (
    last.squared <= ROUTE_TOLERANCE_M ** 2 &&
    (!previous.moving || (last.direction === match.direction && last.alignment >= returnAlignment))
  );
}

function atTerminal(line: Line, distance: number) {
  return distance < 30 || line.length - distance < 30;
}

/** On a hairpin a small GPS error can put a vehicle hundreds of metres
 * away by road. Consider only projections of the new reading, never an
 * extrapolated position. Keep precise fixes and allow terminal turns. */
export function project(line: Line, point: Point, heading: number, prior?: Continuity) {
  let match = matchSegment(line, point, heading);
  if (match.squared > ROUTE_TOLERANCE_M ** 2)
    return { distance: match.distance, direction: match.direction, offRoute: true };
  if (prior?.recovery) {
    const offRoute = !canResume(line, prior, match);
    return { distance: match.distance, direction: match.direction, offRoute };
  }
  if (prior && match.squared > millimetre ** 2 && match.squared <= uncertainty ** 2) {
    // A short turn just beyond a terminal can put a stopped vehicle within
    // 30 m of the stop on the map, but farther away along the road.
    const waiting =
      prior.stopped &&
      (metres(point, line.stops[0].point) <= uncertainty ||
        metres(point, line.stops[line.stops.length - 1].point) <= uncertainty);
    const turning = waiting || atTerminal(line, match.distance) || atTerminal(line, prior.distance);
    const reachable = (distance: number) => {
      const delta = (distance - prior.distance) * prior.direction;
      // Either fix can be displaced by the phone's 30 m accuracy limit.
      // At a terminal the next run may start in either direction.
      return (
        Math.abs(delta) <= prior.travel + 2 * uncertainty && (turning || delta >= -2 * uncertainty)
      );
    };
    const jump = !reachable(match.distance);
    const reversal = !turning && !prior.stopped && match.direction !== prior.direction;
    if (
      (jump || reversal || waiting) &&
      metres(prior.point, along(line, prior.distance).point) <= uncertainty
    ) {
      // Only use a stationary course to distinguish the sides of a terminal.
      const terminalTurn = waiting && !jump;
      const alternative = matchSegment(line, point, heading, {
        byHeading: !prior.stopped || terminalTurn,
        reachable: terminalTurn
          ? (distance) => atTerminal(line, distance) && reachable(distance)
          : reachable,
      });
      if (Number.isFinite(alternative.squared) && (jump || alternative.alignment > match.alignment))
        match = alternative;
    }
  }
  const direction =
    prior?.stopped && !atTerminal(line, match.distance) ? prior.direction : match.direction;
  return { distance: match.distance, direction, offRoute: false };
}
