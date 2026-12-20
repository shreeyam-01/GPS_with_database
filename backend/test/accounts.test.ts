import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { indexNetwork, type Preferences } from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { createApi } from "../src/api";
import { settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore, issueToken } from "../src/fleet";

const network = indexNetwork({ routes, stops, demo: false });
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

async function serve(filename = ":memory:") {
  const admin = { username: "admin", password: issueToken() };
  const config = await settings({ ADMIN_PASSWORD: admin.password }, false);
  const db = openDatabase(filename, false);
  let now = Date.now();
  const app = createApi(new FleetStore(db, network), config, () => now);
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
    return {
      request,
      cookie: () => cookie,
      session: async () => (await request("session")).json(),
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
    user: { username: rider.username, role: "user", preferences: defaults },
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

test("v1 upgrades preserve fleet data, preferences survive restart and cookies expire on restart", async () => {
  const parent = `.artifacts/accounts/${new Date().toISOString().slice(0, 10)}`;
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "restart-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const filename = join(dir, "live.sqlite");
  const v1 = openDatabase(filename, false);
  v1.exec(`DROP TABLE accounts; PRAGMA user_version=1;
    INSERT INTO vehicles(id,name,route_id) VALUES ('bus','Bus','B1');`);
  v1.close();
  const first = await serve(filename);
  expect(first.db.query("SELECT id FROM vehicles").get()).toEqual({ id: "bus" });
  const rider = { username: "Rider-2", password: issueToken() };
  const browser = first.client();
  const { request } = browser;
  await request("register", "POST", rider);
  const save = (input: unknown, headers?: Record<string, string>) =>
    request("preferences", "PUT", input, headers);
  for (const invalid of [
    { saved: ["line:missing"] },
    { saved: ["stop:missing"] },
    { saved: Array(129).fill("line:B1") },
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
