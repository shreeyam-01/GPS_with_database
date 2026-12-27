import {
  FEED_VERSION,
  type FeedDelta,
  type FeedFull,
  FULL_FORMAT,
  feedTraffic,
  LAT_SCALE,
  LON_SCALE,
  NAME_FORMAT,
  SNAPSHOT_CACHE_MS,
  type Snapshot,
} from "@aayo/transit";
import type { Context } from "hono";
import type { FleetStore } from "./fleet";
import { jsonResource } from "./responses";

type Send = ReturnType<typeof jsonResource>;
type Frame = { snapshot: Snapshot; traffic: ReturnType<typeof feedTraffic>; revision: number };
const baseLifetime = 8000;

// Keep a complete fleet independent of all previous frames. A large fleet
// otherwise serializes the same table of road speeds once per vehicle.
function columns({ snapshot, traffic }: Frame): FeedFull {
  const c: FeedFull["columns"] = {
    id: [],
    name: [],
    routeId: [],
    age: [],
    lon: [],
    lat: [],
    speed: [],
    heading: [],
    mm: [],
    direction: [],
    offRoute: [],
    simulated: [],
    unscheduled: [],
  };
  const result: FeedFull = {
    networkVersion: snapshot.networkVersion,
    time: snapshot.time,
    columns: c,
    traffic,
  };
  for (const [i, v] of snapshot.vehicles.entries()) {
    c.id.push(v.id);
    c.name.push(v.name);
    c.routeId.push(v.routeId);
    c.age.push(snapshot.time - v.recordedAt);
    c.lon.push(v.point[0]);
    c.lat.push(v.point[1]);
    c.speed.push(v.speed);
    c.heading.push(v.heading);
    c.mm.push(Math.round(v.distance * 1000));
    c.direction.push(v.direction);
    c.offRoute.push(v.offRoute);
    c.simulated.push(!!v.simulated);
    c.unscheduled.push(!!v.unscheduled);
    if (v.departAt !== undefined) {
      result.departures ??= {};
      result.departures[i] = v.departAt;
    }
    if (v.suggestionBox !== undefined) {
      result.suggestions ??= {};
      result.suggestions[i] = v.suggestionBox;
    }
  }
  return result;
}

// One new sample can change a single road section in a long direction table.
// Compare the public speeds, including zero, and explicitly withdraw expired
// evidence. A missing key on the wire always means "keep the old value".
function trafficChanges(next: Frame["traffic"], prior: Frame["traffic"]) {
  const changes: FeedDelta["traffic"] = {};
  for (const [key, table] of Object.entries(next)) {
    const old = prior[key];
    if (!old) {
      changes[key] = table;
      continue;
    }
    const patch: Record<number, number | null> = {};
    let changed = false;
    for (const i in table) {
      if (table[i] === old[i]) continue;
      patch[i] = table[i];
      changed = true;
    }
    for (const i in old) {
      if (table[i] !== undefined) continue;
      patch[i] = null;
      changed = true;
    }
    if (changed) changes[key] = patch;
  }
  for (const key in prior) if (!next[key]) changes[key] = null;
  return changes;
}

function delta({ snapshot, traffic: speeds, revision }: Frame, base: string, previous: Frame) {
  const update: FeedDelta = {
    time: snapshot.time,
    networkVersion: snapshot.networkVersion,
    base,
    changes: [],
    elapsed: [],
    dx: [],
    dy: [],
    speed: [],
    heading: [],
    mm: [],
    direction: [],
    offRoute: [],
    traffic: trafficChanges(speeds, previous.traffic),
  };
  let last = -1;
  for (const [i, v] of snapshot.vehicles.entries()) {
    const prior = previous.snapshot.vehicles[i];
    if (revision !== previous.revision && prior.name !== v.name) {
      update.names ??= {};
      update.names[i] = v.name;
    }
    if (prior.recordedAt === v.recordedAt) continue;
    update.changes.push(i - last);
    last = i;
    update.elapsed.push(v.recordedAt - prior.recordedAt);
    update.dx.push((v.point[0] - prior.point[0]) * LON_SCALE);
    update.dy.push((v.point[1] - prior.point[1]) * LAT_SCALE);
    update.speed.push(v.speed);
    update.heading.push(prior.heading === v.heading ? null : v.heading);
    // The public snapshot already reports projected distance to the millimetre.
    update.mm.push(Math.round(v.distance * 1000) - Math.round(prior.distance * 1000));
    update.direction.push(v.direction);
    update.offRoute.push(v.offRoute);
    if (v.departAt !== undefined) {
      update.departures ??= {};
      update.departures[i] = v.departAt;
    }
  }
  return update;
}

/** One public snapshot per second and one response per known base, independent
 * of rider count. Never cache an arbitrary header value or a private record. */
export function liveFeed(store: FleetStore, clock: () => number) {
  const bases = new Map<string, Frame>();
  const updates = new Map<string, Send>();
  let current: Frame | undefined;
  let full: Send | undefined;
  let compact: Send | undefined;
  let cursor = "";
  let expire: ReturnType<typeof setTimeout> | undefined;
  return (c: Context) => {
    const now = clock();
    const invalid = current?.revision !== store.revision || now < current.snapshot.time;
    if (!current || invalid || now - current.snapshot.time >= SNAPSHOT_CACHE_MS) {
      const next = store.liveSnapshot(now, invalid ? undefined : current?.snapshot);
      const prior = current?.snapshot.vehicles;
      // A new assignment, suggestion link, withdrawal or expired position
      // invalidates all row numbers, including replacements of the same size.
      if (
        !current ||
        now < current.snapshot.time ||
        (invalid &&
          (current.revision + 1 !== store.revision || store.renameRevision !== store.revision)) ||
        prior?.length !== next.vehicles.length ||
        next.vehicles.some((v, i) => v.id !== prior[i].id || v.recordedAt < prior[i].recordedAt)
      )
        bases.clear();
      else {
        bases.set(cursor, current);
        // Rapid renames can rebuild faster than the one-second timer.
        for (const [key, entry] of bases)
          if (bases.size > 8 || now - entry.snapshot.time > baseLifetime) bases.delete(key);
      }
      updates.clear();
      full = undefined;
      compact = undefined;
      current = { snapshot: next, traffic: feedTraffic(next), revision: store.revision };
      cursor = FEED_VERSION + crypto.randomUUID();
      // Drop even the last public coordinates and encoded bodies on a quiet
      // server. The age check below also applies between snapshot rebuilds.
      clearTimeout(expire);
      expire = setTimeout(() => {
        if (current) store.stopTracking(current.snapshot);
        bases.clear();
        updates.clear();
        current = undefined;
        full = undefined;
        compact = undefined;
      }, baseLifetime).unref();
    }
    const active = current.snapshot.vehicles.length > 0;
    if (active) {
      c.header("Vary", "Aayo-Base, Aayo-Full, Aayo-Delta");
      c.header("Aayo-Cursor", cursor);
    }
    const key = active && c.req.header("Aayo-Base");
    const base = key && bases.get(key);
    if (
      key &&
      base &&
      now - base.snapshot.time <= baseLifetime &&
      (base.revision === current.revision || c.req.header("Aayo-Delta") === NAME_FORMAT)
    ) {
      let send = updates.get(key);
      if (!send) {
        send = jsonResource(delta(current, key, base), "no-store", "popular");
        updates.set(key, send);
      }
      return send(c);
    }
    if (active && c.req.header("Aayo-Full") === FULL_FORMAT) {
      compact ??= jsonResource(columns(current), "no-store", "popular");
      return compact(c);
    }
    full ??= jsonResource(current.snapshot, "no-store");
    return full(c);
  };
}
