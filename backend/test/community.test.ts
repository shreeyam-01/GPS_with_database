import { afterEach, expect, test } from "bun:test";
import { indexNetwork } from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { createApi } from "../src/api";
import { settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore, issueToken } from "../src/fleet";

const origin = "http://127.0.0.1:3000";
const submit = "/api/contributions";
const queue = "/api/admin/contributions";
const download = `${queue}/export`;
const route = { kind: "route", from: "Ratna Park", to: "भर्‍याङ" };
const stop = { kind: "stop", stop: "चोक", location: "पूर्वतर्फ" };
const change = { kind: "change", route: "B1", change: "Now serves the east bay" };
const frequency = { kind: "frequency", route: "B1", intervalMinutes: 15, period: "Weekdays" };
const review = { action: "review", expected: "pending" };
const dismiss = { action: "dismiss", expected: "pending" };
const day = 86_400_000;
const index = indexNetwork({ routes, stops, demo: true });
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const close of cleanup.splice(0)) close();
});

async function fixture() {
  const db = openDatabase(":memory:", true);
  cleanup.push(() => db.close());
  let now = Date.parse("2026-12-22T00:00:00Z");
  const app = createApi(new FleetStore(db, index), await settings({}, true), () => now);
  function client() {
    let cookie = "";
    return async (path: string, body?: object, headers?: Record<string, string>) => {
      const res = await app.request(path, {
        method: body ? "POST" : "GET",
        headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie, ...headers },
        body: body && JSON.stringify(body),
      });
      const issued = res.headers.get("Set-Cookie");
      if (issued) cookie = issued.split(";")[0];
      if (path.startsWith(queue) || (path === submit && body))
        expect(res.headers.get("Cache-Control")).toBe("no-store");
      return res;
    };
  }
  const guest = client();
  const admin = client();
  const login = async () =>
    expect((await admin("/api/session", { username: "admin", password: "" })).ok).toBe(true);
  await login();
  return {
    guest,
    admin,
    client,
    db,
    login,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test("anonymous reports are normalized, deduplicated and never published or tied to a rider", async () => {
  const { guest, admin, client, db } = await fixture();
  const rider = client();
  expect((await rider("/api/register", { username: "rider", password: issueToken() })).ok).toBe(
    true,
  );
  const catalogue = await (await guest("/api/network")).text();
  for (const input of [route, stop, change, frequency]) {
    const res = await guest(submit, input);
    expect(res.status).toBe(202);
    expect(res.headers.get("Set-Cookie")).toBeNull();
    expect(await res.json()).toEqual({ received: true });
  }
  const duplicate = await rider(submit, { to: route.to, from: "  RATNA   Park ", kind: "route" });
  expect(await duplicate.json()).toEqual({ received: true });
  expect((await guest(submit)).status).toBe(404);
  for (const [request, code] of [
    [guest, 401],
    [rider, 403],
  ] as const) {
    expect((await request(queue)).status).toBe(code);
    expect((await request(download)).status).toBe(code);
    expect((await request(`${queue}/1`, review)).status).toBe(code);
  }
  expect((await admin(`${queue}/1`, review, { Origin: "https://other.example" })).status).toBe(403);
  const { items, next } = await (await admin(queue)).json();
  expect(next).toBeNull();
  expect(items.map((row: { proposal: object }) => row.proposal)).toEqual([
    route,
    stop,
    change,
    frequency,
  ]);
  expect(JSON.stringify(db.query("SELECT * FROM contributions").all())).not.toContain("rider");
  expect((await admin(`${queue}/1`, review)).ok).toBe(true);
  expect((await admin(`${queue}/1`, dismiss)).status).toBe(409);
  expect((await admin(`${queue}/2`, dismiss)).ok).toBe(true);
  expect(db.query("SELECT proposal FROM contributions WHERE id=2").get()).toEqual({
    proposal: null,
  });
  expect(await (await guest(submit, stop)).json()).toEqual({ received: true });
  const file = await admin(download);
  expect(file.headers.get("Content-Disposition")).toContain("attachment");
  expect((await file.json()).reviewed).toEqual([{ ...items[0], decidedAt: items[0].submittedAt }]);
  expect(await (await guest("/api/network")).text()).toBe(catalogue);
  expect((await admin(`${queue}/1`, { ...dismiss, expected: "reviewed" })).ok).toBe(true);
  expect((await (await admin(download)).json()).reviewed).toEqual([]);
});

test("same-origin strict JSON, field bounds and decision validation", async () => {
  const { guest, admin } = await fixture();
  expect((await guest(submit, route, { Origin: "" })).status).toBe(403);
  expect((await guest(submit, route, { "Content-Type": "text/plain" })).status).toBe(415);
  for (const input of [
    { ...route, from: "   " },
    { ...route, via: "a".repeat(241) },
    { ...stop, stop: "a".repeat(81) },
    { ...stop, location: "East\u202eBay" },
    { ...change, change: "..." },
    { ...change, email: "extra" },
    { ...frequency, intervalMinutes: 0 },
    { ...frequency, intervalMinutes: 10.5 },
    { ...frequency, intervalMinutes: 361 },
    { kind: "driver" },
  ])
    expect((await guest(submit, input)).status).toBe(422);
  expect((await admin(`${queue}/1`, { ...review, action: "publish" })).status).toBe(422);
  expect((await admin(`${queue}?status=dismissed`)).status).toBe(400);
  expect((await admin(`${queue}?after=-1`)).status).toBe(400);
  expect((await (await admin(queue)).json()).items).toEqual([]);
});

test("bounded attempts, rolling write limits and stable oldest-first pages", async () => {
  const { guest, admin, advance } = await fixture();
  for (let i = 0; i < 20; i++)
    expect((await guest(submit, { ...route, to: String(i) })).status).toBe(202);
  expect((await guest(submit, route)).status).toBe(429);
  for (let i = 0; i < 39; i++) expect((await guest(submit, {})).status).toBe(422);
  expect((await guest(submit, {})).status).toBe(429);
  advance(60_000);
  expect((await guest(submit, route)).status).toBe(202);
  const { items, next } = await (await admin(queue)).json();
  expect(items.length).toBe(20);
  expect(next).toBe(20);
  await admin(`${queue}/1`, dismiss);
  const second = await (await admin(`${queue}?after=${next}`)).json();
  expect(second.items.map((r: { proposal: object }) => r.proposal)).toEqual([route]);
  expect(second.next).toBeNull();
});

test("daily and total storage caps survive decisions; expired items leave the queue and export", async () => {
  const { guest, admin, advance, login, db } = await fixture();
  for (const input of [route, stop, frequency]) await guest(submit, input);
  await admin(`${queue}/1`, review);
  await admin(`${queue}/2`, dismiss);
  db.exec(`WITH RECURSIVE ids(n) AS (SELECT 4 UNION ALL SELECT n+1 FROM ids WHERE n<200)
    INSERT INTO contributions(submitted_at,fingerprint,proposal)
    SELECT submitted_at,n,proposal FROM ids JOIN contributions ON id=1`);
  advance(60_000);
  expect((await guest(submit, change)).status).toBe(429);
  advance(day);
  expect((await guest(submit, change)).status).toBe(202);
  expect(db.query("SELECT id FROM contributions WHERE id=2").get()).toBeNull();
  db.exec(`WITH RECURSIVE ids(n) AS (SELECT 201 UNION ALL SELECT n+1 FROM ids WHERE n<2000)
    INSERT INTO contributions(submitted_at,fingerprint,proposal)
    SELECT submitted_at,n,proposal FROM ids JOIN contributions ON id=1`);
  expect((await guest(submit, stop)).status).toBe(429);
  advance(30 * day);
  await login();
  expect((await (await admin(download)).json()).reviewed).toEqual([]);
  expect((await guest(submit, stop)).status).toBe(202);
  advance(90 * day);
  await login();
  expect((await (await admin(queue)).json()).items).toEqual([]);
  expect(db.query("SELECT id FROM contributions").get()).toBeNull();
});
