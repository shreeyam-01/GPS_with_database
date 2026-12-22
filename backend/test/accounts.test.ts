import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { indexNetwork, MAX_SAVED, type Preferences, type Session } from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { createApi } from "../src/api";
import { settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore, issueToken } from "../src/fleet";

const network = indexNetwork({ routes, stops, demo: false });
const revisionHeader = "X-Aayo-Preference-Revision";
const defaults: Preferences = {
  saved: [],
  recent: [],
  mode: "all",
  language: "en",
  homeStop: null,
};
const choices: Preferences = {
  saved: ["line:B1", "stop:ratna-park"],
  recent: ["ratna-park"],
  language: "ne",
  homeStop: "ratna-park",
  mode: "bus",
};
const anonymous = { authenticated: false, demoLogin: false, user: null };
const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function serve(filename = ":memory:", catalogue = network) {
  const admin = { username: "admin", password: issueToken() };
  const config = await settings({ ADMIN_PASSWORD: admin.password }, false);
  const db = openDatabase(filename, false);
  let now = Date.now();
  const app = createApi(new FleetStore(db, catalogue), config, () => now);
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => app.fetch(req) });
  cleanup.push(async () => {
    await server.stop(true);
    db.close();
  });
  function client(initial = "") {
    let cookie = initial;
    async function request(
      path: string,
      method = "GET",
      body?: unknown,
      headers: Record<string, string> = {},
    ) {
      const response = await fetch(new URL(`/api/${path}`, server.url), {
        method,
        proxy: false,
        verbose: false,
        headers: {
          Origin: config.origin,
          Cookie: cookie,
          "Content-Type": "application/json",
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const updated = response.headers.get("Set-Cookie");
      if (updated) cookie = updated.split(";")[0];
      return response;
    }
    const session = async () => (await request("session")).json() as Promise<Session>;
    return {
      request,
      cookie: () => cookie,
      session,
      user: async () => {
        const { user } = await session();
        if (!user) throw new Error("Expected a signed-in test client.");
        return user;
      },
    };
  }
  return {
    admin,
    db,
    client,
    expire: () => {
      now += 8 * 3600_000;
    },
  };
}

test("viewing is public, registration creates only riders and admin access is role restricted", async () => {
  const { client, admin, db, expire } = await serve();
  const { request, session } = client();
  const rider = { username: "Rider_1", password: issueToken() };
  expect(await session()).toEqual(anonymous);
  for (const path of ["network", "live"]) expect((await request(path)).status).toBe(200);
  expect((await request("admin/fleet")).status).toBe(401);
  expect((await request("preferences", "PUT", choices)).status).toBe(401);
  const register = (body: unknown) => request("register", "POST", body);
  for (const invalid of [
    { ...rider, role: "admin" },
    { ...rider, username: "_bad" },
    { ...rider, username: "ab" },
    { ...rider, password: "a".repeat(11) },
    { ...rider, password: "a".repeat(129) },
  ])
    expect((await register(invalid)).status).toBe(422);
  expect((await register({ ...rider, username: "Admin" })).status).toBe(409);
  const response = await register(rider);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    authenticated: true,
    demoLogin: false,
    user: {
      username: rider.username,
      role: "user",
      preferences: defaults,
      preferenceRevision: expect.any(String),
    },
  });
  const row = db
    .query<{ password_hash: string }, []>(
      "SELECT password_hash FROM accounts WHERE username='rider_1'",
    )
    .get();
  expect(row?.password_hash).toStartWith("$argon2id$");
  expect((await register({ ...rider, username: "RIDER_1" })).status).toBe(409);
  expect((await request("admin/fleet")).status).toBe(403);
  expect((await request("admin/vehicles", "POST", {})).status).toBe(403);
  expect((await request("session", "POST", admin)).status).toBe(200);
  expect(await session()).toMatchObject({ user: { role: "admin", preferences: defaults } });
  expect((await request("admin/fleet")).status).toBe(200);
  expect((await request("account", "DELETE", { password: admin.password })).status).toBe(403);
  expect(
    (
      await request("password", "PUT", {
        currentPassword: admin.password,
        newPassword: issueToken(),
      })
    ).status,
  ).toBe(403);
  expire();
  expect(await session()).toEqual(anonymous);
});

test("registration can set the initial language without importing travel history", async () => {
  const { client } = await serve();
  const first = client();
  const rider = { username: "Rider-ne", password: issueToken() };
  const register = (extra: object) => first.request("register", "POST", { ...rider, ...extra });
  for (const extra of [
    { language: "fr" },
    { language: null },
    { language: "ne", saved: choices.saved },
  ])
    expect((await register(extra)).status).toBe(422);

  const response = await register({ language: "ne" });
  const preferences: Preferences = { ...defaults, language: "ne" };
  expect(await response.json()).toMatchObject({ user: { role: "user", preferences } });
  const user = await first.user();
  expect(user.preferences).toEqual(preferences);
  expect((await register({ language: "en" })).status).toBe(409);
  const second = client();
  expect((await second.request("session", "POST", rider)).status).toBe(200);
  expect(await second.user()).toEqual(user);
  const saved = await second.request("preferences", "PUT", choices, {
    [revisionHeader]: user.preferenceRevision,
  });
  expect(saved.ok).toBe(true);
  expect((await first.user()).preferences).toEqual(choices);
});

test("v1 upgrades preserve fleet data, preferences survive restart and cookies expire on restart", async () => {
  const parent = `.artifacts/accounts/${new Date().toISOString().slice(0, 10)}`;
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "restart-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const filename = join(dir, "live.sqlite");
  const v1 = openDatabase(filename, false);
  v1.exec(`DROP TABLE traffic;
    DROP TABLE contributions;
    DROP TABLE suggestions;
    DROP TABLE suggestion_boxes;
    DROP TABLE accounts;
    ALTER TABLE vehicles DROP COLUMN mode;
    ALTER TABLE fixes DROP COLUMN shape_version;
    ALTER TABLE vehicles DROP COLUMN revision;
    ALTER TABLE devices DROP COLUMN revision;
    PRAGMA user_version=1;
    INSERT INTO vehicles(id,name,route_id) VALUES ('bus','Bus','B1');`);
  v1.close();
  const first = await serve(filename);
  expect(first.db.query("SELECT id,mode FROM vehicles").get()).toEqual({ id: "bus", mode: "bus" });
  const rider = { username: "Rider-2", password: issueToken() };
  const browser = first.client();
  const { request } = browser;
  await request("register", "POST", rider);
  const save = async (input: unknown, headers?: Record<string, string>) =>
    request("preferences", "PUT", input, {
      [revisionHeader]: (await browser.user()).preferenceRevision,
      ...headers,
    });
  for (const invalid of [
    { saved: ["line:missing"] },
    { saved: ["stop:missing"] },
    { saved: Array(MAX_SAVED + 1).fill("line:B1") },
    { recent: ["missing"] },
    { recent: Array(9).fill("ratna-park") },
    { homeStop: "missing" },
    { language: "fr" },
    { mode: "tram" },
  ])
    expect((await save({ ...choices, ...invalid })).status).toBe(422);
  expect((await save(choices, { Origin: "https://other.example" })).status).toBe(403);
  expect(
    await (
      await save(
        {
          ...choices,
          saved: [...choices.saved, ...choices.saved],
          recent: [...choices.recent, ...choices.recent],
        },
        { "X-Aayo-User": "rider-2" },
      )
    ).json(),
  ).toEqual(choices);
  await request("session", "POST", first.admin);
  const operatorChoices = { ...defaults, language: "ne" };
  expect((await save(operatorChoices)).status).toBe(200);
  expect((await save(choices, { "X-Aayo-User": rider.username })).status).toBe(409);
  const oldCookie = browser.cookie();
  await cleanup.pop()?.();
  const second = await serve(filename);
  const restarted = second.client(oldCookie);
  expect(await restarted.session()).toEqual(anonymous);
  await restarted.request("session", "POST", second.admin);
  expect(await restarted.session()).toMatchObject({ user: { preferences: operatorChoices } });
  await restarted.request("session", "POST", { ...rider, username: "RIDER-2" });
  expect(await restarted.session()).toMatchObject({
    user: { username: rider.username, preferences: choices },
  });
});

test("only one write per base revision commits; a retry uses the returned preferences and revision", async () => {
  const { client, admin } = await serve();
  const one = client();
  const two = client();
  const rider = { username: "Rider5", password: issueToken() };
  await one.request("register", "POST", rider);
  await two.request("session", "POST", rider);
  const revision = (await one.user()).preferenceRevision;
  expect((await two.session()).user?.preferenceRevision).toBe(revision);
  expect((await one.request("preferences", "PUT", choices)).status).toBe(400);
  const edits: Preferences[] = [
    { ...defaults, saved: choices.saved },
    { ...defaults, language: "ne" },
  ];
  const results = await Promise.all(
    [one, two].map((browser, i) =>
      browser.request("preferences", "PUT", edits[i], { [revisionHeader]: revision }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = results.findIndex((r) => r.ok);
  const latest = await one.user();
  expect(latest.preferences).toEqual(edits[winner]);
  expect(latest.preferenceRevision).not.toBe(revision);
  expect(results[winner].headers.get(revisionHeader)).toBe(latest.preferenceRevision);
  expect(await results[1 - winner].json()).toMatchObject({ current: latest });
  const merged: Preferences = { ...defaults, language: "ne", saved: choices.saved };
  const response = await two.request("preferences", "PUT", merged, {
    [revisionHeader]: latest.preferenceRevision,
  });
  expect(await response.json()).toEqual(merged);
  expect((await one.session()).user?.preferences).toEqual(merged);
  await one.request("session", "POST", admin);
  const changed = await one.request("preferences", "PUT", choices, { [revisionHeader]: revision });
  expect(changed.status).toBe(409);
  expect(await changed.json()).not.toHaveProperty("current");
  expect((await one.session()).user?.preferences).toEqual(defaults);
});

test("an account at capacity can still save settings and remove bookmarks", async () => {
  const extra = Array.from({ length: MAX_SAVED }, (_, i) => ({ ...stops[0], id: `test-${i}` }));
  const { client, admin } = await serve(
    ":memory:",
    indexNetwork({ routes, stops: [...stops, ...extra], demo: false }),
  );
  const browser = client();
  await browser.request("session", "POST", admin);
  const saved = extra.map((s) => `stop:${s.id}`);
  let revision = (await browser.user()).preferenceRevision;
  for (const prefs of [
    { ...defaults, saved },
    { ...defaults, saved, language: "ne" },
    { ...defaults, saved: saved.slice(1), language: "ne" },
  ]) {
    const result = await browser.request("preferences", "PUT", prefs, {
      [revisionHeader]: revision,
    });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual(prefs);
    revision = result.headers.get(revisionHeader) ?? "";
    expect((await browser.user()).preferenceRevision).toBe(revision);
  }
});

test("retired catalogue entries are filtered on read and the next save persists cleanup", async () => {
  const line = routes.find((r) => r.mode !== "bus" && !r.stops.includes("ratna-park"));
  if (!line) throw new Error("Expected a non-bus route outside Ratna Park.");
  const active = indexNetwork({
    routes: [line],
    stops: stops.filter((s) => line.stops.includes(s.id)),
    demo: false,
  });
  const { client, admin, db } = await serve(":memory:", active);
  const kept: Preferences = {
    ...defaults,
    saved: [`line:${line.id}`, `stop:${line.stops[0]}`],
    recent: [line.stops[0]],
    language: "ne",
  };
  const old = {
    ...choices,
    saved: [...choices.saved, ...kept.saved],
    recent: [...choices.recent, ...kept.recent],
  };
  db.run("UPDATE accounts SET preferences=? WHERE username='admin'", [JSON.stringify(old)]);
  const browser = client();
  await browser.request("session", "POST", admin);
  const user = await browser.user();
  expect(user.preferences).toEqual(kept);
  const headers = { [revisionHeader]: user.preferenceRevision };
  expect(
    (await browser.request("preferences", "PUT", { ...kept, mode: "bus" }, headers)).status,
  ).toBe(422);
  const next = { ...kept, language: "en" };
  const response = await browser.request("preferences", "PUT", next, headers);
  expect(await response.json()).toEqual(next);
  const stored = db
    .query<{ preferences: string }, []>("SELECT preferences FROM accounts WHERE username='admin'")
    .get();
  expect(stored && JSON.parse(stored.preferences)).toEqual(next);
});

test("only one concurrent password change can commit for the same credentials", async () => {
  const { client } = await serve();
  const one = client();
  const two = client();
  const rider = { username: "Rider4", password: issueToken() };
  await one.request("register", "POST", rider);
  await two.request("session", "POST", rider);
  const changes = [issueToken(), issueToken()];
  const results = await Promise.all(
    [one, two].map((browser, i) =>
      browser.request("password", "PUT", {
        currentPassword: rider.password,
        newPassword: changes[i],
      }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  const password = changes[results.findIndex((r) => r.ok)];
  expect((await client().request("session", "POST", { ...rider, password })).status).toBe(200);
});

test("password changes rotate the cookie, and changing or deleting revokes every rider session", async () => {
  const { client } = await serve();
  const one = client();
  const two = client();
  const rider = { username: "Rider3", password: issueToken() };
  await one.request("register", "POST", rider);
  await two.request("session", "POST", rider);
  const old = one.cookie();
  const newPassword = issueToken();
  const change = (currentPassword: string) =>
    one.request("password", "PUT", { currentPassword, newPassword });
  expect((await change(issueToken())).status).toBe(401);
  expect(await (await change(rider.password)).json()).toMatchObject({ authenticated: true });
  expect(one.cookie()).not.toEqual(old);
  expect(await client(old).session()).toEqual(anonymous);
  expect(await two.session()).toEqual(anonymous);
  expect((await two.request("session", "POST", rider)).status).toBe(401);
  const updated = { ...rider, password: newPassword };
  expect((await two.request("session", "POST", updated)).status).toBe(200);
  expect((await one.request("account", "DELETE", { password: rider.password })).status).toBe(401);
  expect(await (await one.request("account", "DELETE", { password: newPassword })).json()).toEqual(
    anonymous,
  );
  expect(await two.session()).toEqual(anonymous);
  expect((await two.request("session", "POST", updated)).status).toBe(401);
  expect((await one.request("register", "POST", rider)).status).toBe(200);
  expect(await two.session()).toEqual(anonymous);
});
