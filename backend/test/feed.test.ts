import { expect, test } from "bun:test";
import { brotliDecompressSync } from "node:zlib";
import {
  type FeedDelta,
  type FeedFull,
  type FeedSnapshot,
  feedCursor,
  feedHeaders,
  restoreFeed,
  type Snapshot,
} from "@aayo/transit";
import { createApi } from "../src/api";
import { pilot, validateCatalogue } from "../src/catalogue";
import { settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore } from "../src/fleet";
import { roadService } from "../src/road-service";
import { sample } from "../src/simulator";

const network = validateCatalogue(pilot, true);
const start = Date.UTC(2026, 11, 22, 3, 15);

test("only send a cursor when this client understands its format", () => {
  expect(feedCursor(new Headers())).toBeUndefined();
  expect(feedCursor(new Headers({ "Aayo-Cursor": "v1-old" }))).toBeUndefined();
  expect(feedCursor(new Headers({ "Aayo-Cursor": "v2-new" }))).toBe("v2-new");
});

test("compact full fleets are opt-in and can replace a missing base", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 3, 100, false, false);
  store.provision(registered);
  for (const unit of senders) store.ingest(sample(unit, start), unit.token, start);
  const source = store.snapshot(start);
  const [first, second, third] = source.vehicles;
  first.suggestionBox = "public-link";
  first.traffic = { 1: 0, 2: 14.7 };
  first.recordedAt = start + 1;
  Object.assign(second, { routeId: first.routeId, direction: first.direction, offRoute: true });
  Object.assign(third, {
    routeId: first.routeId,
    direction: first.direction,
    simulated: false,
    unscheduled: undefined,
    traffic: first.traffic,
  });
  store.snapshot = () => source;
  const app = createApi(store, await settings({}, true), () => start);
  const legacy = await app.request("/api/live", { headers: { "Aayo-Full": "unknown" } });
  const expected = await legacy.json();
  expect(expected.vehicles).toHaveLength(3);
  expect(legacy.headers.get("Vary")).toContain("Aayo-Full");
  const cold = await app.request("/api/live", { headers: feedHeaders() });
  const expired = await app.request("/api/live", { headers: feedHeaders("v2-expired") });
  expect(cold.headers.get("Aayo-Cursor")).toBe(legacy.headers.get("Aayo-Cursor"));
  expect(cold.headers.get("ETag")).not.toBe(legacy.headers.get("ETag"));
  expect(cold.headers.get("ETag")).toBe(expired.headers.get("ETag"));
  const body: FeedFull = await cold.json();
  expect(body.columns.age[0]).toBe(-1);
  expect(body.suggestions).toEqual({ 0: "public-link" });
  expect(JSON.parse(JSON.stringify(restoreFeed(body)))).toEqual(expected);
  expect(JSON.parse(JSON.stringify(restoreFeed(await expired.json())))).toEqual(expected);
  body.columns.lat.pop();
  expect(() => restoreFeed(body)).toThrow();
});

test("reader count and arbitrary base headers cannot trigger extra fleet queries", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 24, 100, false, false);
  store.provision(registered);
  for (const unit of senders) store.ingest(sample(unit, start), unit.token, start);
  const original = store.snapshot.bind(store);
  let queries = 0;
  store.snapshot = (now) => {
    queries++;
    return original(now);
  };
  let time = start;
  const app = createApi(store, await settings({}, true), () => time);
  const first = await app.request("/api/live");
  const base = feedCursor(first.headers) ?? "";
  time += 5000;
  const tags = new Set<string | null>();
  for (let i = 0; i < 1000; i++) {
    const response = await app.request("/api/live", {
      headers: { "Aayo-Base": i % 2 ? base : `unsupported-${i}`, "Accept-Encoding": "gzip" },
    });
    tags.add(response.headers.get("ETag"));
    await response.arrayBuffer();
  }
  expect(tags.size).toBe(2);
  expect(queries).toBe(2);
});

test("both Brotli encodings belong to exactly one shared frame", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 300, 100, false, false);
  store.provision(registered);
  let time = start;
  const app = createApi(store, await settings({}, true), () => time);
  const report = () => {
    for (const unit of senders) store.ingest(sample(unit, time), unit.token, time);
  };
  const headers = { ...feedHeaders(), "Accept-Encoding": "br" };
  const read = async () => {
    const res = await app.request("/api/live", { headers });
    expect(res.headers.get("Content-Encoding")).toBe("br");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.bytes();
    const text = brotliDecompressSync(body).toString();
    return {
      size: body.length,
      text,
      tag: res.headers.get("ETag"),
      cursor: feedCursor(res.headers),
    };
  };
  report();
  for (let i = 0; i < 8; i++) await read();
  // Invalidate the first frame immediately, including any pending work.
  time += 5000;
  report();
  const initial = await read();
  expect(JSON.parse(initial.text).time).toBe(time);
  for (let i = 0; i < 7; i++) expect(await read()).toEqual(initial);
  const deadline = performance.now() + 2000;
  let result = initial;
  while (result.size === initial.size && performance.now() < deadline) {
    await Bun.sleep(5);
    result = await read();
  }
  expect(result.size).toBeLessThan(initial.size);
  expect(result).toEqual({ ...initial, size: result.size });
  const plain = await app.request("/api/live", { headers: feedHeaders() });
  expect(await plain.text()).toBe(initial.text);
});

test("riders with different polling phases share a frame but expire independently", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 3, 100, false, false);
  store.provision(registered);
  let time = start;
  const app = createApi(store, await settings({}, true), () => time);
  const read = (headers: Record<string, string>) => app.request("/api/live", { headers });
  const report = (unit: (typeof senders)[number]) =>
    store.ingest(sample(unit, time), unit.token, time);
  for (const unit of senders) report(unit);
  const early = await read(feedHeaders());
  const a = { ...restoreFeed(await early.json()), cursor: feedCursor(early.headers) };
  time += 3000;
  report(senders[0]);
  const late = await read({});
  const b = { ...(await late.json()), cursor: feedCursor(late.headers) ?? "" };

  time += 3000;
  report(senders[1]);
  const first = await read(feedHeaders(a.cursor));
  const second = await read({ "Aayo-Base": b.cursor });
  expect(feedCursor(first.headers)).toBe(feedCursor(second.headers));
  expect(first.headers.get("ETag")).not.toBe(second.headers.get("ETag"));
  const fromA: FeedDelta = await first.json();
  const fromB: FeedDelta = await second.json();
  expect(fromA.changes).toHaveLength(2);
  expect(fromB.changes).toHaveLength(1);
  const reference = await (await read({})).json();
  for (const next of [restoreFeed(fromA, a), restoreFeed(fromB, b)])
    expect(JSON.parse(JSON.stringify(next))).toEqual(reference);

  time += 3000;
  const expired = await (await read(feedHeaders(a.cursor))).json();
  const valid = await (await read(feedHeaders(b.cursor))).json();
  expect(expired.columns.id).toHaveLength(3);
  expect(valid.base).toBe(b.cursor);
  expect(restoreFeed(expired)).toEqual(restoreFeed(valid, b));
});

test("patch a direction without losing unchanged sections or mutating the previous frame", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 1, 100, false, false);
  store.provision(registered);
  const [unit] = senders;
  let time = start;
  store.ingest(sample(unit, start), unit.token, start);
  const { routeId, direction } = store.snapshot(start).vehicles[0];
  const key = `${routeId}:${direction}`;
  const insert = db.query("INSERT INTO traffic VALUES(?,?,?,?,?,?,36000,4)");
  for (const i of [0, 1, 2]) insert.run(start, network.version, routeId, direction, i, 150);
  const app = createApi(store, await settings({}, true), () => time);
  const first = await app.request("/api/live");
  const cursor = feedCursor(first.headers) ?? "";
  const previous: FeedSnapshot = { ...(await first.json()), cursor };
  db.exec("DELETE FROM traffic WHERE section=0; UPDATE traffic SET metres=0 WHERE section=2");
  insert.run(start, network.version, routeId, direction, 3, 120);
  time += 5000;
  const res = await app.request("/api/live", { headers: { "Aayo-Base": cursor } });
  const update: FeedDelta = await res.json();
  expect(update.changes).toEqual([]);
  expect(update.traffic[key]).toEqual({ 0: null, 2: 0, 3: 12 });
  const next = restoreFeed(update, previous);
  expect(next.vehicles[0].traffic).toEqual({ 1: 15, 2: 0, 3: 12 });
  expect(previous.vehicles[0].traffic).toEqual({ 0: 15, 1: 15, 2: 15 });
  expect(JSON.parse(JSON.stringify(next))).toEqual(await (await app.request("/api/live")).json());
});

for (const scheduled of [false, true]) {
  test(`shared updates reconstruct every public field (scheduled=${scheduled})`, async () => {
    using db = openDatabase(":memory:", true);
    const store = new FleetStore(db, network);
    const { registered, senders } = roadService(network, 300, 100, scheduled, false);
    store.provision(registered);
    let time = start;
    const app = createApi(store, await settings({}, true), () => time);
    const read = (cursor?: string) =>
      app.request("/api/live", { headers: cursor ? { "Aayo-Base": cursor } : {} });
    let previous: FeedSnapshot | undefined;
    let traffic = false;
    let dwell = false;
    for (let tick = 0; tick < 12; tick++) {
      for (const [i, unit] of senders.entries()) {
        if (tick && tick % 2 !== i % 2) continue;
        store.ingest(unit.reading?.(time) ?? sample(unit, time), unit.token, time);
      }
      const response = await read(previous?.cursor);
      const cursor = response.headers.get("Aayo-Cursor") ?? "";
      expect(cursor).toMatch(/^v2-/);
      expect(response.headers.get("Vary")).toContain("Aayo-Base");
      expect(response.headers.get("Vary")).toContain("Accept-Encoding");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const body: Snapshot | FeedDelta = await response.json();
      if (previous) {
        if ("vehicles" in body) throw new Error("Expected incremental update");
        expect(body.changes.length).toBe(150);
        expect(() => restoreFeed(body)).toThrow();
        const wrong = { ...previous, cursor };
        expect(() => restoreFeed(body, wrong)).toThrow();
      }
      const restored = restoreFeed(body, previous);
      const full: Snapshot = await (await read()).json();
      expect(JSON.parse(JSON.stringify(restored))).toEqual(full);
      const compact = await app.request("/api/live", { headers: feedHeaders() });
      const initial: FeedFull = await compact.json();
      expect(initial.columns.id).toHaveLength(300);
      expect(JSON.parse(JSON.stringify(restoreFeed(initial)))).toEqual(full);
      expect((await read("unknown")).headers.get("Aayo-Cursor")).toBe(cursor);
      expect((await (await read("unknown")).json()).vehicles).toEqual(full.vehicles);
      traffic ||= restored.vehicles.some((v) => v.traffic);
      dwell ||= restored.vehicles.some((v) => v.departAt);
      previous = { ...restored, cursor };
      time += 5000;
    }
    expect(traffic).toBe(!scheduled);
    expect(dwell).toBe(scheduled);
    if (!scheduled && previous) {
      const idle: FeedDelta = await (await read(previous.cursor)).json();
      expect(idle.changes).toEqual([]);
      expect(idle.traffic).toEqual({});
      const same = restoreFeed(idle, previous);
      expect(same.vehicles.every((v, i) => v === previous?.vehicles[i])).toBe(true);
      // Traffic can disappear without any new vehicle report.
      db.exec("DELETE FROM traffic");
      time += 1000;
      const cleared: FeedDelta = await (await read(previous.cursor)).json();
      expect(cleared.changes).toEqual([]);
      expect(Object.values(cleared.traffic)).toContain(null);
      expect(restoreFeed(cleared, previous).vehicles.some((v) => v.traffic)).toBe(false);
      expect(previous.vehicles.some((v) => v.traffic)).toBe(true);
    }
  });
}

test("return a complete fleet after expiry, replacement, withdrawal, clock rollback or restart", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 2, 100, false, false);
  store.provision(registered);
  let time = start;
  const config = await settings({}, true);
  let app = createApi(store, config, () => time);
  const read = async (cursor = "") => {
    const res = await app.request("/api/live", { headers: { "Aayo-Base": cursor } });
    return { data: await res.json(), cursor: res.headers.get("Aayo-Cursor") ?? "" };
  };
  const send = (i: number) => {
    const unit = senders[i];
    store.ingest(sample(unit, time), unit.token, time);
  };
  send(0);
  const first = await read();
  time += 5000;
  const idle = await read(first.cursor);
  expect(idle.data.changes).toEqual([]);
  time += 5000;
  const missed = await read(first.cursor);
  expect(missed.data.vehicles).toEqual(first.data.vehicles);
  time -= 1;
  const rollback = await read(missed.cursor);
  expect(rollback.data.vehicles).toEqual(first.data.vehicles);
  app = createApi(store, config, () => time);
  expect((await read(rollback.cursor)).data.vehicles).toEqual(first.data.vehicles);
  time = start + 300_000;
  const expiring = await read();
  time += 1001;
  send(1);
  const swapped = await read(expiring.cursor);
  expect(swapped.data.vehicles.map((v: { id: string }) => v.id)).toEqual([senders[1].vehicle.id]);
  store.provision([]);
  expect((await read(swapped.cursor)).data.vehicles).toEqual([]);
});

test("a rename replaces every legacy base and updates opted-in readers without a new fix", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const [unit] = roadService(network, 1, 100).senders;
  const vehicle = { ...unit.vehicle, id: "bus" };
  store.saveVehicle(vehicle, true, start);
  const { token } = store.addDevice("gps", vehicle.id, start);
  store.ingest({ ...sample(unit, start), deviceId: "gps" }, token, start);
  let time = start;
  const app = createApi(store, await settings({}, true), () => time);
  const read = (base = "") => app.request("/api/live", { headers: { "Aayo-Base": base } });
  const original = await read();
  const first = original.headers.get("Aayo-Cursor") ?? "";
  const prior: FeedSnapshot = { ...(await original.json()), cursor: first };
  time += 5000;
  const second = (await read(first)).headers.get("Aayo-Cursor") ?? "";
  expect(second).not.toBe(first);
  const revision = store.fleet(time).vehicles[0].revision;
  store.saveVehicle({ ...vehicle, name: "Renamed" }, false, time, `"${revision}"`);
  const modern = (cursor: string) => app.request("/api/live", { headers: feedHeaders(cursor) });
  const patched = await modern(first);
  const update: FeedDelta = await patched.json();
  expect(patched.headers.get("Vary")).toContain("Aayo-Delta");
  expect(update.names).toEqual({ 0: "Renamed" });
  expect(update.changes).toEqual([]);
  expect(restoreFeed(update, prior)).toEqual(await (await read()).json());
  expect(prior.vehicles[0].name).toBe(vehicle.name);
  for (const names of [null, [], "bus", { "-1": "bus" }, { 1: "bus" }, { 0: false }, { 0: "" }])
    expect(() => restoreFeed({ ...update, names } as FeedDelta, prior)).toThrow();
  for (const cursor of [first, second]) {
    const result = await read(cursor);
    expect(result.headers.get("Aayo-Cursor")).not.toBe(second);
    expect((await result.json()).vehicles[0].name).toBe("Renamed");
    const old = await app.request("/api/live", {
      headers: { ...feedHeaders(cursor), "Aayo-Delta": "unknown" },
    });
    expect((await old.json()).columns.name).toEqual(["Renamed"]);
  }
  const rename = (name: string) => {
    const rev = store.fleet(time).vehicles[0].revision;
    store.saveVehicle({ ...vehicle, name }, false, time, `"${rev}"`);
  };
  time += 1000;
  store.ingest({ ...sample(unit, time), deviceId: "gps" }, token, time);
  rename("सवारी १२");
  const moving: FeedDelta = await (await modern(first)).json();
  expect(moving.names).toEqual({ 0: "सवारी १२" });
  expect(moving.changes).toEqual([1]);
  expect(JSON.parse(JSON.stringify(restoreFeed(moving, prior)))).toEqual(
    await (await read()).json(),
  );
  // Even edits within one millisecond cannot grow the history unboundedly.
  for (let i = 0; i < 8; i++) {
    rename(`Name ${i}`);
    await (await read()).arrayBuffer();
  }
  const evicted = await modern(first);
  expect((await evicted.json()).columns.name).toEqual(["Name 7"]);
  // Never bridge an unrelated edit just because the latest edit was a rename.
  store.addDevice("other", null, time);
  rename("Last name");
  const reset = await modern(feedCursor(evicted.headers) ?? "");
  expect((await reset.json()).columns.name).toEqual(["Last name"]);
});

test("large live frames reread committed fixes and expire unchanged rows and traffic", () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 1001, 100, false, false);
  store.provision(registered);
  const send = (i: number, t: number) => {
    const unit = senders[i];
    store.ingest(sample(unit, t), unit.token, t);
  };
  for (let i = 0; i < 1000; i++) send(i, start);
  const first = store.liveSnapshot(start);
  const [parked] = first.vehicles;
  const verify = (prior: Snapshot, t: number) => {
    const next = store.liveSnapshot(t, prior);
    expect(next).toEqual(store.snapshot(t));
    return next;
  };

  expect(() =>
    db.transaction(() => {
      send(2, start + 1000);
      throw new Error("abort batch");
    })(),
  ).toThrow("abort batch");
  send(3, start + 1000);
  send(3, start + 1500);
  const moved = verify(first, start + 2000);
  expect(moved.vehicles[0]).toBe(parked);
  expect(moved.vehicles.filter((v) => v.recordedAt !== start)).toHaveLength(1);
  db.query("INSERT INTO traffic VALUES(?,?,?,?,?,?,36000,4)").run(
    start,
    network.version,
    parked.routeId,
    parked.direction,
    0,
    150,
  );
  const traffic = verify(moved, start + 3000);
  expect(traffic.vehicles[0].traffic).toEqual({ 0: 15 });
  expect(parked.traffic).toBeUndefined();
  db.exec("DELETE FROM traffic");
  const cleared = verify(traffic, start + 4000);
  expect(cleared.vehicles[0].traffic).toBeUndefined();
  send(1000, start + 5000);
  const added = verify(cleared, start + 5000);
  expect(added.vehicles).toHaveLength(1001);
  // The previous reader's frame, an old clock and an evicted frame
  // cannot reuse the change set belonging to a different snapshot.
  const old = verify(cleared, start + 6000);
  const rollback = verify(old, start + 5500);
  store.stopTracking(rollback);
  send(10, start + 7000);
  const resumed = verify(rollback, start + 7000);
  const expired = verify(resumed, start + 300_001);
  expect(expired.vehicles).toHaveLength(3);
  store.provision([]);
  expect(verify(expired, start + 301_000).vehicles).toHaveLength(0);
});

test("relative coordinates preserve the last binary digit and fractional phone readings", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 2, 100, false, false);
  store.provision(registered);
  let time = start;
  const app = createApi(store, await settings({}, true), () => time);
  const read = (base = "") => app.request("/api/live", { headers: { "Aayo-Base": base } });
  const [first, last] = senders;
  const fix = { ...sample(last, time), headingDegrees: 123.456789, speedKmph: 18.125 };
  store.ingest(sample(first, time), first.token, time);
  store.ingest(fix, last.token, time);
  const initial = await read();
  const cursor = initial.headers.get("Aayo-Cursor") ?? "";
  const previous: FeedSnapshot = { ...(await initial.json()), cursor };
  time += 8000;
  const next = {
    ...fix,
    recordedAt: new Date(time).toISOString(),
    longitude: fix.longitude - 2 ** -46,
    latitude: fix.latitude + 2 ** -48,
  };
  store.ingest(next, last.token, time);
  const update: FeedDelta = await (await read(cursor)).json();
  expect(update.changes).toEqual([2]);
  expect(update.dx).toEqual([-1]);
  expect(update.dy).toEqual([1]);
  expect(update.heading).toEqual([null]);
  const result = restoreFeed(update, previous);
  expect(result.vehicles[1].point).toEqual([next.longitude, next.latitude]);
  expect(result.vehicles[1].heading).toBe(fix.headingDegrees);
  expect(result.vehicles[1].speed).toBe(fix.speedKmph);
  expect(() => restoreFeed({ ...update, changes: [0] }, previous)).toThrow();
  expect(() => restoreFeed({ ...update, dx: [] }, previous)).toThrow();
  expect(() => restoreFeed({ ...update, elapsed: [0] }, previous)).toThrow();
  expect(() => restoreFeed({ ...update, changes: [3] }, previous)).toThrow();
  // An expired base cannot slip through on a cached response within the same second.
  time++;
  for (const old of [cursor, cursor.replace("v2-", "v1-")])
    expect((await (await read(old)).json()).vehicles).toHaveLength(2);
});
