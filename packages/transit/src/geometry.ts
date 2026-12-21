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

/** Match an observation to a line segment, never to the closest stop alone. */
export function project(line: Line, point: Point, heading: number) {
  let bestSquared = Number.POSITIVE_INFINITY;
  // Distances below are squared metres. A rounded heading can favour the
  // far side of a shallow bend. Use it to break ties only within 1 mm².
  const tie = 0.001 ** 2;
  let distance = 0;
  let forward = 0;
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
    if (squared > bestSquared + tie) continue;
    const angle = bearing(a, b);
    // At a vertex, prefer the segment collinear with the heading.
    if (
      Math.abs(squared - bestSquared) < tie &&
      alignment(angle, heading) < alignment(forward, heading)
    )
      continue;
    bestSquared = squared;
    distance = line.vertices[i - 1] + t * (line.vertices[i] - line.vertices[i - 1]);
    forward = angle;
  }
  const direction: Direction = Math.cos(((heading - forward) * Math.PI) / 180) >= 0 ? 1 : -1;
  return { distance, direction, offRoute: bestSquared > 250 ** 2 };
}

function alignment(a: number, b: number) {
  return Math.abs(Math.cos(((a - b) * Math.PI) / 180));
}
