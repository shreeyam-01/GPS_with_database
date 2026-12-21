import { afterEach, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  indexNetwork,
  type SuggestionBox,
  type SuggestionInvitation,
  type SuggestionPage,
} from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { newKeys, seal, unseal, validNote } from "../../frontend/src/suggestions/notes";
import { createApi } from "../src/api";
import { type Settings, settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore, issueToken } from "../src/fleet";
import { INVITATION_MS, NOTE_MS } from "../src/suggestions";

const origin = "https://transit.example";
const operator = { username: "admin", password: issueToken() };
const driver = { username: "first-driver", password: issueToken() };
const company = { username: "office-account", password: issueToken() };
const vehicle = { id: "valley-21", name: "Valley Bus 21", routeId: "B1" };
const manage = `/api/admin/vehicles/${vehicle.id}/suggestions`;
const publicBox = `/api/suggestions/${vehicle.id}`;
const links = "/api/inbox/links";
const notes = "/api/inbox/notes";
const invite = { username: driver.username, office: null };
const office = { username: company.username, office: "Sample fleet" };
const start = Date.parse("2026-12-01T23:59:00+05:45");
const index = indexNetwork({ routes, stops, demo: false });
const cleanup: Array<() => void> = [];
let config: Settings;
let keys: Awaited<ReturnType<typeof newKeys>>;
beforeAll(async () => {
  config = await settings({ ADMIN_PASSWORD: operator.password, APP_ORIGIN: origin }, false);
  keys = await newKeys();
});
afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close();
});

async function fixture(filename = ":memory:", restore = false) {
  const db = openDatabase(filename, false);
  cleanup.push(() => db.close());
  const store = new FleetStore(db, index);
  let now = start;
  if (!restore) store.saveVehicle(vehicle, true, now);
  const app = createApi(store, config, () => now);
  function client() {
    let cookie = "";
    return async (
      path: string,
      method = "GET",
      data?: unknown,
      headers?: Record<string, string>,
    ) => {
      const response = await app.request(path, {
        method,
        headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookie, ...headers },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      const issued = response.headers.get("set-cookie");
      if (issued) cookie = issued.split(";")[0];
      if (!path.startsWith("/api/network"))
        expect(response.headers.get("cache-control")).toBe("no-store");
      return response;
    };
  }
  const guest = client(),
    admin = client(),
    reader = client(),
    other = client();
  expect((await admin("/api/session", "POST", operator)).ok).toBe(true);
  const access = restore ? "/api/session" : "/api/register";
  expect((await reader(access, "POST", driver)).ok).toBe(true);
  expect((await other(access, "POST", company)).ok).toBe(true);
  const current = () => store.fleet(now).vehicles[0];
  const revision = () => ({ "If-Match": `"${current().revision}"` });
  async function open(
    body: { username: string; office: string | null } = invite,
    client = reader,
    key = keys,
  ) {
    expect((await admin(manage, "POST", body, revision())).status).toBe(201);
    const [offer]: SuggestionInvitation[] = await (await client(links)).json();
    expect(
      (await client(`${links}/${offer.id}`, "POST", { publicKey: key.publicKey, vehicle })).status,
    ).toBe(200);
    return (await (await guest(publicBox)).json()) as SuggestionBox;
  }
  return {
    store,
    db,
    guest,
    admin,
    reader,
    other,
    current,
    revision,
    open,
    at: (time: number) => {
      now = time;
    },
  };
}

test("invitations require an operator, an explicit recipient and acceptance by that account", async () => {
  const { store, guest, admin, reader, other, current, revision, at } = await fixture();
  for (const path of [links, notes]) {
    expect((await guest(path)).status).toBe(401);
    expect((await admin(path)).status).toBe(403);
  }
  expect((await guest(manage)).status).toBe(401);
  expect((await other(manage, "POST", invite, revision())).status).toBe(403);
  expect((await admin(manage, "POST", invite)).status).toBe(412);
  for (const invalid of [
    { ...invite, username: "admin" },
    { ...invite, username: "unknown" },
    { ...invite, office: " " },
    { ...invite, office: "\u202eabc" },
    { username: invite.username },
  ]) {
    expect((await admin(manage, "POST", invalid, revision())).status).toBe(422);
  }
  expect((await admin(manage, "POST", invite, revision())).status).toBe(201);
  expect((await admin(manage, "POST", office, revision())).status).toBe(409);
  expect(current().suggestions).toBe("pending");
  expect((await guest(publicBox)).status).toBe(404);
  const [offer]: SuggestionInvitation[] = await (await reader(links)).json();
  expect(offer).toMatchObject({ vehicle, office: null, expiresAt: start + INVITATION_MS });
  expect(await (await other(links)).json()).toEqual([]);
  const path = `${links}/${offer.id}`;
  const accept = { publicKey: keys.publicKey, vehicle };
  expect((await other(path, "POST", accept)).status).toBe(409);
  expect((await other(path, "DELETE")).status).toBe(404);
  expect((await reader(path, "POST", accept, { Origin: "https://another.example" })).status).toBe(
    403,
  );
  for (const publicKey of [
    { ...keys.publicKey, d: "private material" },
    { ...keys.publicKey, kty: "EC" },
    { ...keys.publicKey, n: "A".repeat(512) },
  ]) {
    expect((await reader(path, "POST", { publicKey, vehicle })).status).toBe(422);
  }
  expect(
    (await reader(path, "POST", { ...accept, vehicle: { ...vehicle, routeId: "B2" } })).status,
  ).toBe(409);
  at(start + INVITATION_MS);
  expect((await reader(path, "POST", accept)).status).toBe(401);
  await reader("/api/session", "POST", driver);
  await other("/api/session", "POST", company);
  await admin("/api/session", "POST", operator);
  expect((await reader(path, "POST", accept)).status).toBe(409);
  expect(await (await reader(links)).json()).toEqual([]);
  expect(await (await admin(manage)).json()).toEqual({ link: null });
  expect(current().suggestions).toBeUndefined();
  store.prune(start + INVITATION_MS);
  expect((await admin(manage, "POST", office, revision())).status).toBe(201);
  const [fresh] = await (await other(links)).json();
  expect((await other(`${links}/${fresh.id}`, "DELETE")).status).toBe(200);
  expect((await guest(publicBox)).status).toBe(404);
});

test("only the original recipient gets the encrypted note, even across disconnects and reassignments", async () => {
  const { store, db, open, guest, admin, reader, other, at } = await fixture();
  const box = await open();
  expect(box).toEqual({ id: box.id, vehicle, office: null, publicKey: keys.publicKey });
  expect(
    (await reader(`${links}/${box.id}`, "POST", { publicKey: keys.publicKey, vehicle })).status,
  ).toBe(409);
  const text = "अर्को बिसौनीको नाम बताइदिनुहोस्।\nधन्यवाद 🙏";
  const body = await seal(box, text);
  expect(JSON.stringify(body)).not.toContain(text);
  expect((await guest(publicBox, "POST", body, { Origin: "null" })).status).toBe(403);
  for (const data of [
    { ...body, text },
    { ...body, username: driver.username },
    { ...body, latitude: 27 },
    { ...body, envelope: text },
    { ...body, envelope: "e.a.b.c.d" },
  ])
    expect((await guest(publicBox, "POST", data)).status).toBe(422);
  expect((await guest(publicBox, "POST", body)).status).toBe(202);
  expect((await guest(publicBox, "POST", body)).status).toBe(202);
  expect((await reader(notes, "GET", undefined, { "X-Aayo-User": company.username })).status).toBe(
    403,
  );
  expect((await reader(links, "GET", undefined, { "X-Aayo-User": driver.username })).status).toBe(
    200,
  );
  const page: SuggestionPage = await (await reader(notes)).json();
  expect(page.notes).toHaveLength(1);
  const [note] = page.notes;
  expect(note.day).toBe("2026-12-01");
  expect(Object.keys(note).sort()).toEqual([
    "boxId",
    "day",
    "envelope",
    "id",
    "routeId",
    "vehicleId",
  ]);
  expect(keys.privateKey.extractable).toBe(false);
  expect(await unseal(note, keys.privateKey)).toBe(text);
  expect(db.serialize().includes(Buffer.from(text))).toBe(false);
  for (const url of [manage, "/api/admin/fleet", "/api/live", publicBox, "/api/session"]) {
    const visible = await (await admin(url)).text();
    expect(
      visible.includes(note.envelope) || visible.includes(text) || visible.includes(note.id),
    ).toBe(false);
  }
  expect((await other(`${notes}/${note.id}`, "DELETE")).status).toBe(404);
  expect((await admin(`${notes}/${note.id}`, "DELETE")).status).toBe(403);
  expect((await admin(manage, "DELETE", undefined, { "If-Match": `"${box.id}"` })).ok).toBe(true);
  expect((await guest(publicBox, "POST", body)).status).toBe(409);
  const second = await newKeys();
  const next = await open(office, other, second);
  expect(next.office).toBe(office.office);
  expect(next.id).not.toBe(box.id);
  expect((await admin(manage, "DELETE", undefined, { "If-Match": `"${box.id}"` })).status).toBe(
    412,
  );
  expect((await guest(publicBox, "POST", await seal(box, "Old draft"))).status).toBe(409);
  expect(await (await other(notes)).json()).toEqual({ notes: [], next: null });
  expect((await other(`${notes}?before=${note.id}`)).status).toBe(409);
  await expect(unseal(note, second.privateKey)).rejects.toThrow();
  await expect(unseal({ ...note, routeId: "B2" }, keys.privateKey)).rejects.toThrow();
  const newBody = await seal(next, "Thank you for waiting.");
  expect((await guest(publicBox, "POST", newBody)).status).toBe(202);
  const later = await (await other(notes)).json();
  expect(await unseal(later.notes[0], second.privateKey)).toBe("Thank you for waiting.");
  expect(await (await reader(notes)).json()).toEqual(page);
  expect((await reader(`${notes}/${note.id}`, "DELETE")).ok).toBe(true);
  expect(await (await reader(notes)).json()).toEqual({ notes: [], next: null });
  expect(db.query("SELECT envelope FROM suggestions WHERE id=?").get(note.id)).toEqual({
    envelope: null,
  });
  at(start + NOTE_MS);
  await other("/api/session", "POST", company);
  expect(await (await other(notes)).json()).toEqual({ notes: [], next: null });
  store.prune(start + NOTE_MS);
  expect(db.query("SELECT 1 FROM suggestions").get()).toBeNull();
});

test("fixed-size notes, per-vehicle limits, idempotent retries and private paging", async () => {
  const { open, guest, reader, at } = await fixture();
  const box = await open();
  const samples = ["a", "न".repeat(500), "🙏".repeat(250), "भर्‍याङ"];
  for (const value of ["", "  ", "a".repeat(501), "a\u202eb", "a\0b", "a\ud800"])
    expect(validNote(value)).toBe(false);
  for (const text of samples) expect(validNote(text)).toBe(true);
  const batch = await Promise.all(Array.from({ length: 22 }, (_, i) => seal(box, samples[i % 4])));
  expect(new Set(batch.map(({ envelope }) => envelope.length)).size).toBe(1);
  for (let i = 0; i < batch.length; i++) {
    if (i && i % 5 === 0) {
      expect((await guest(publicBox, "POST", batch[i])).status).toBe(429);
      expect((await guest(publicBox, "POST", batch[i - 1])).status).toBe(202);
      at(start + 60_000 * (i / 5));
    }
    expect((await guest(publicBox, "POST", batch[i])).status).toBe(202);
  }
  const first: SuggestionPage = await (await reader(notes)).json();
  expect(first.notes).toHaveLength(20);
  expect(first.notes[0].day).toBe("2026-12-02");
  const second: SuggestionPage = await (await reader(`${notes}?before=${first.next}`)).json();
  expect(second.notes).toHaveLength(2);
  expect(second.next).toBeNull();
  expect(new Set([...first.notes, ...second.notes].map((n) => n.id)).size).toBe(22);
});

test("a deleted note still counts against daily and service-wide limits until they roll over", async () => {
  const { db, open, guest, reader, at, store } = await fixture();
  const box = await open();
  const original = await seal(box, "Thank you for the clearer signs.");
  expect((await guest(publicBox, "POST", original)).status).toBe(202);
  const [note] = (await (await reader(notes)).json()).notes;
  expect((await reader(`${notes}/${note.id}`, "DELETE")).ok).toBe(true);
  expect((await guest(publicBox, "POST", original)).status).toBe(202);
  expect(await (await reader(notes)).json()).toEqual({ notes: [], next: null });

  // Seed receipts for the other 149 submissions in this minute. Leave room
  // on the tested vehicle, then fill its daily quota in earlier minutes.
  const insert = db.query(`INSERT INTO suggestions
    SELECT ?,owner_id,?,vehicle_id,route_id,?,NULL FROM suggestions WHERE id=?`);
  for (let i = 0; i < 149; i++)
    insert.run(`service-${i}`, `other-box-${Math.floor(i / 5)}`, start, note.id);
  const next = await seal(box, "Please announce the next stop.");
  expect((await guest(publicBox, "POST", next)).status).toBe(429);
  at(start + 60_000);
  expect((await guest(publicBox, "POST", next)).status).toBe(202);
  for (let i = 0; i < 98; i++)
    insert.run(`daily-${i}`, box.id, start - (1 + Math.floor(i / 5)) * 60_000, note.id);
  const last = await seal(box, "Please mark the exit.");
  expect((await guest(publicBox, "POST", last)).status).toBe(429);
  const roll = start - 20 * 60_000 + 86_400_000;
  at(roll - 1);
  expect((await guest(publicBox, "POST", last)).status).toBe(429);
  at(roll);
  expect((await guest(publicBox, "POST", last)).status).toBe(202);
  store.prune(start + 86_400_000);
  expect(db.query("SELECT 1 FROM suggestions WHERE envelope IS NULL").get()).toBeNull();
});

test("survives restart, refuses a changed route and purges on account deletion", async () => {
  const root = `.artifacts/transit/${new Date().toISOString().slice(0, 10)}`;
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "notes-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "private.sqlite");
  const first = await fixture(path);
  const box = await first.open();
  const body = await seal(box, "Please label this bus more clearly.");
  expect((await first.guest(publicBox, "POST", body)).status).toBe(202);
  first.db.close();
  const { db, guest, reader, store, current } = await fixture(path, true);
  expect((await (await reader(notes)).json()).notes[0].envelope === body.envelope).toBe(true);
  store.saveVehicle({ ...vehicle, routeId: "B2" }, false, start, `"${current().revision}"`);
  expect((await guest(publicBox, "POST", await seal(box, "Before the reassignment"))).status).toBe(
    409,
  );
  const deviceId = "valley-gps";
  const { token } = store.addDevice(deviceId, vehicle.id, start);
  store.ingest(
    {
      deviceId,
      longitude: 85.31622,
      latitude: 27.70615,
      speedKmph: 0,
      headingDegrees: 0,
      recordedAt: new Date(start).toISOString(),
    },
    token,
    start,
  );
  const liveVehicle = async () => (await (await guest("/api/live")).json()).vehicles[0];
  expect((await liveVehicle()).suggestionBox).toBe(box.id);
  expect((await reader("/api/account", "DELETE", { password: driver.password })).status).toBe(200);
  expect((await guest(publicBox)).status).toBe(404);
  expect((await liveVehicle()).suggestionBox).toBeUndefined();
  expect(db.query("SELECT 1 FROM suggestions").get()).toBeNull();
  expect((await reader("/api/register", "POST", driver)).ok).toBe(true);
  expect(await (await reader(notes)).json()).toEqual({ notes: [], next: null });
  expect(await (await reader(links)).json()).toEqual([]);
});
