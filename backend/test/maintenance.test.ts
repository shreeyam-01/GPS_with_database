import { afterEach, expect, jest, spyOn, test } from "bun:test";
import { indexNetwork } from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { createApi } from "../src/api";
import { settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore, RETENTION_MS } from "../src/fleet";
import { startMaintenance } from "../src/maintenance";

const network = indexNetwork({ routes, stops, demo: true });
const config = await settings({}, true);
const start = Date.UTC(2026, 0, 2);
const close: (() => void)[] = [];

afterEach(() => {
  for (const fn of close.splice(0).reverse()) fn();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function fixture() {
  jest.useFakeTimers();
  jest.setSystemTime(start);
  const db = openDatabase(":memory:", true);
  close.push(() => db.close());
  const store = new FleetStore(db, network);
  function insert(id: string, recorded: number) {
    db.run("INSERT INTO devices(id, token_hash, assigned_at) VALUES (?, ?, 0)", [id, id]);
    db.run(
      `INSERT INTO fixes(device_id, recorded_at, received_at, lon, lat, speed, heading,
      distance, direction, off_route) VALUES (?, ?, ?, 85, 27, 0, 0, 0, 1, 0)`,
      [id, recorded, start],
    );
  }
  const fixes = () => db.query("SELECT device_id FROM fixes ORDER BY device_id").values().flat();
  const block = () =>
    db.exec(`CREATE TRIGGER prevent_cleanup BEFORE DELETE ON fixes
    BEGIN SELECT RAISE(ABORT, 'private failure details'); END;`);
  return { store, db, insert, fixes, block };
}

async function check(app: ReturnType<typeof createApi>, ready: boolean) {
  const response = await app.request("/healthz");
  expect(response.status).toBe(ready ? 200 : 503);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual(
    ready ? { status: "ok", mode: "demo" } : { status: "unavailable" },
  );
}

test("startup cleanup fails closed without logging SQLite details or scheduling work", () => {
  const { store, insert, block } = fixture();
  insert("expired", start - RETENTION_MS - 1);
  block();
  const timers = jest.getTimerCount();
  expect(() => startMaintenance(store)).toThrow(new Error("Startup location cleanup failed."));
  expect(jest.getTimerCount()).toBe(timers);
});

test("cleanup uses recorded time, retries until recovery, then resumes minute sweeps", async () => {
  const { store, db, insert, fixes, block } = fixture();
  insert("expired", start - RETENTION_MS - 1);
  insert("boundary", start - RETENTION_MS);
  insert("recent", start - RETENTION_MS + 80_000);
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  const info = spyOn(console, "info").mockImplementation(() => {});
  const prune = spyOn(store, "prune");
  const maintenance = startMaintenance(store);
  close.push(maintenance.stop);
  const app = createApi(store, config, Date.now, maintenance.ready);
  expect(fixes()).toEqual(["boundary", "recent"]);
  block();
  jest.advanceTimersByTime(59_999);
  await check(app, true);
  jest.advanceTimersByTime(1);
  await check(app, false);
  jest.advanceTimersByTime(10_000);
  await check(app, false);
  expect(prune.mock.calls).toEqual([[start], [start + 60_000], [start + 70_000]]);
  expect(warn.mock.calls).toEqual([["Location cleanup failed. Retrying in 10 seconds."]]);
  db.exec("DROP TRIGGER prevent_cleanup");
  jest.advanceTimersByTime(9_999);
  await check(app, false);
  jest.advanceTimersByTime(1);
  await check(app, true);
  expect(info.mock.calls).toEqual([["Location cleanup recovered."]]);
  expect(fixes()).toEqual(["recent"]);
  jest.advanceTimersByTime(59_999);
  expect(fixes()).toEqual(["recent"]);
  jest.advanceTimersByTime(1);
  expect(fixes()).toEqual([]);
});

test("stopping during a retry cancels cleanup and keeps readiness down", async () => {
  const { store, db, insert, fixes, block } = fixture();
  insert("boundary", start - RETENTION_MS);
  const maintenance = startMaintenance(store);
  const app = createApi(store, config, Date.now, maintenance.ready);
  block();
  spyOn(console, "warn").mockImplementation(() => {});
  jest.advanceTimersByTime(60_000);
  maintenance.stop();
  maintenance.stop();
  db.exec("DROP TRIGGER prevent_cleanup");
  jest.advanceTimersByTime(120_000);
  expect(fixes()).toEqual(["boundary"]);
  await check(app, false);
});

test("health reads the mode on every check and handles missing or unreadable settings", async () => {
  const { store, db } = fixture();
  const app = createApi(store, config);
  await check(app, true);
  db.exec("UPDATE settings SET demo=0");
  await check(app, false);
  db.exec("DELETE FROM settings");
  await check(app, false);
  db.exec("INSERT INTO settings VALUES (1,1)");
  await check(app, true);
  db.exec("DROP TABLE settings");
  await check(app, false);
});
