import { type Direction, type Snapshot, scheduledUnit, type TrackedVehicle } from "./types";

// A delta is valid for exactly one ordered fleet. Readers that send neither
// a cursor nor a full-format preference still get an ordinary Snapshot.
export type FeedSnapshot = Snapshot & { cursor?: string };
type Speeds = NonNullable<TrackedVehicle["traffic"]>;
export const FEED_VERSION = "v2-";
export const FULL_FORMAT = "columns-v1";
export const NAME_FORMAT = "names-v1";

// Old servers ignore Aayo-Delta and send a full replacement on an edit.
export function feedHeaders(cursor?: string, names = true): Record<string, string> {
  return {
    "Aayo-Full": FULL_FORMAT,
    ...(cursor && { "Aayo-Base": cursor, ...(names && { "Aayo-Delta": NAME_FORMAT }) }),
  };
}

/** A client can still read full fleets from a different server release. */
export function feedCursor(headers: Headers) {
  const value = headers.get("Aayo-Cursor");
  return value?.startsWith(FEED_VERSION) ? value : undefined;
}

// All accepted longitudes are in [64, 128) and latitudes in [16, 32).
// Within each range adjacent doubles are exactly 2^-46 and 2^-48 apart.
// Express movement in those units, so we can send small integers without
// rounding a coordinate. Revisit both scales if the service area changes.
export const LON_SCALE = 2 ** 46;
export const LAT_SCALE = 2 ** 48;

/** All vehicles on the same route and direction share one speed table.
 * Only tables visible in the public snapshot can serve as a delta base. */
export function feedTraffic(snapshot: Snapshot) {
  const traffic: Record<string, Speeds> = {};
  for (const v of snapshot.vehicles) {
    if (v.traffic) traffic[`${v.routeId}:${v.direction}`] = v.traffic;
  }
  return traffic;
}

export type FeedFull = Omit<Snapshot, "vehicles"> & {
  columns: {
    id: string[];
    name: string[];
    routeId: string[];
    age: number[];
    lon: number[];
    lat: number[];
    speed: number[];
    heading: number[];
    mm: number[];
    direction: Direction[];
    offRoute: boolean[];
    simulated: boolean[];
    unscheduled: boolean[];
  };
  traffic: Record<string, Speeds>;
  departures?: Record<number, number>;
  suggestions?: Record<number, string>;
};

function unpack({ time, networkVersion, columns: c, traffic, departures, suggestions }: FeedFull) {
  if (Object.values(c).some((column) => column.length !== c.id.length))
    throw new Error("Incomplete GPS fleet.");
  const vehicles = c.id.map((id, i): TrackedVehicle => {
    const vehicle: TrackedVehicle = {
      id,
      name: c.name[i],
      routeId: c.routeId[i],
      recordedAt: time - c.age[i],
      point: [c.lon[i], c.lat[i]],
      speed: c.speed[i],
      heading: c.heading[i],
      distance: c.mm[i] / 1000,
      direction: c.direction[i],
      offRoute: c.offRoute[i],
      simulated: c.simulated[i],
      unscheduled: c.unscheduled[i] || undefined,
      departAt: departures?.[i],
      suggestionBox: suggestions?.[i],
    };
    if (!vehicle.offRoute && !scheduledUnit(vehicle))
      vehicle.traffic = traffic[`${vehicle.routeId}:${vehicle.direction}`];
    return vehicle;
  });
  return { time, networkVersion, vehicles };
}

// Columns keep similar numbers together for HTTP compression. An absolute
// speed or heading may be fractional; never quantize a phone's measurement.
export type FeedDelta = Omit<Snapshot, "vehicles"> & {
  base: string;
  names?: Record<number, string>;
  changes: number[];
  elapsed: number[];
  dx: number[];
  dy: number[];
  speed: number[];
  heading: (number | null)[];
  mm: number[];
  direction: Direction[];
  offRoute: boolean[];
  departures?: Record<number, number>;
  traffic: Record<string, Record<number, number | null> | null>;
};

export function restoreFeed(
  data: Snapshot | FeedFull | FeedDelta,
  previous?: FeedSnapshot,
): Snapshot {
  if ("vehicles" in data) return data;
  if ("columns" in data) return unpack(data);
  if (
    !previous?.cursor?.startsWith(FEED_VERSION) ||
    data.base !== previous.cursor ||
    data.networkVersion !== previous.networkVersion ||
    data.time < previous.time ||
    [
      data.elapsed,
      data.dx,
      data.dy,
      data.speed,
      data.heading,
      data.mm,
      data.direction,
      data.offRoute,
    ].some((column) => column.length !== data.changes.length)
  )
    throw new Error("GPS update does not match the last snapshot.");

  const vehicles = previous.vehicles.slice();
  // A stationary vehicle can be renamed without a new GPS capture.
  if (data.names !== undefined) {
    if (!data.names || typeof data.names !== "object" || Array.isArray(data.names))
      throw new Error("Invalid vehicle names.");
    for (const [key, name] of Object.entries(data.names)) {
      const index = Number(key);
      if (
        !Number.isInteger(index) ||
        String(index) !== key ||
        !vehicles[index] ||
        typeof name !== "string" ||
        !name.trim()
      )
        throw new Error("Invalid vehicle name.");
      vehicles[index] = { ...vehicles[index], name };
    }
  }
  const traffic = feedTraffic(previous);
  for (const [key, patch] of Object.entries(data.traffic)) {
    if (patch === null) {
      delete traffic[key];
      continue;
    }
    // Several vehicles (and the previous frame) may share the same table.
    const speeds = { ...traffic[key] };
    for (const section in patch) {
      const value = patch[section];
      if (value === null) delete speeds[section];
      else speeds[section] = value;
    }
    traffic[key] = speeds;
  }
  let i = -1;
  for (const [j, gap] of data.changes.entries()) {
    i += gap;
    const prior = vehicles[i];
    if (!prior || !Number.isInteger(gap) || gap <= 0 || !(data.elapsed[j] > 0))
      throw new Error("Invalid GPS update.");
    vehicles[i] = {
      ...prior,
      recordedAt: prior.recordedAt + data.elapsed[j],
      point: [prior.point[0] + data.dx[j] / LON_SCALE, prior.point[1] + data.dy[j] / LAT_SCALE],
      speed: data.speed[j],
      heading: data.heading[j] ?? prior.heading,
      distance: (Math.round(prior.distance * 1000) + data.mm[j]) / 1000,
      direction: data.direction[j],
      offRoute: data.offRoute[j],
      departAt: data.departures?.[i],
    };
  }
  // A section's speed can change or expire even for vehicles that did not move.
  // Scheduled demo services never use observed traffic.
  for (const [i, v] of vehicles.entries()) {
    const speeds =
      v.offRoute || scheduledUnit(v) ? undefined : traffic[`${v.routeId}:${v.direction}`];
    if (v.traffic !== speeds) vehicles[i] = { ...v, traffic: speeds };
  }
  return { time: data.time, networkVersion: data.networkVersion, vehicles };
}
