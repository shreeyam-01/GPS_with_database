import { expect, test } from "bun:test";
import { pilot, validateCatalogue } from "../src/catalogue";
import { openDatabase } from "../src/database";
import { FleetStore, issueToken } from "../src/fleet";
import { roadService } from "../src/road-service";
import { sample } from "../src/simulator";
import { telemetryWriter } from "../src/telemetry";

const network = validateCatalogue(pilot, true);
const now = Date.UTC(2026, 11, 22);

test("concurrent fixes keep per-device errors, ordering, retries and committed state", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 130, 100);
  store.provision(registered);
  const send = telemetryWriter(store);
  const [first, second] = senders;
  const fix = sample(first, now);
  const results = await Promise.allSettled([
    send(fix, first.token, now),
    send({ ...fix, speedKmph: 99 }, first.token, now),
    send(sample(second, now), issueToken(), now),
    send({ ...sample(second, now), accuracyM: 70 }, second.token, now),
    send(sample(first, now + 10), first.token, now + 10),
    ...senders.map((unit) => send(sample(unit, now), unit.token, now)),
  ]);
  expect(results.slice(0, 6)).toMatchObject([
    { status: "fulfilled", value: "accepted" },
    { status: "rejected", reason: { status: 409 } },
    { status: "rejected", reason: { status: 401 } },
    { status: "rejected", reason: { status: 422, code: "accuracy" } },
    { status: "rejected", reason: { status: 429 } },
    { status: "fulfilled", value: "duplicate" },
  ]);
  expect(results.slice(6).every((r) => r.status === "fulfilled" && r.value === "accepted")).toBe(
    true,
  );
  expect(store.snapshot(now).vehicles).toHaveLength(130);
});

test("a failed database write rolls back the group, acknowledges none and permits retry", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, 3, 100);
  store.provision(registered);
  const send = telemetryWriter(store);
  const group = () =>
    Promise.allSettled(senders.map((unit) => send(sample(unit, now), unit.token, now)));
  db.exec(`CREATE TRIGGER fail BEFORE INSERT ON fixes WHEN NEW.device_id='demo-gps-0002'
    BEGIN SELECT RAISE(ABORT, 'test failure'); END`);
  expect((await group()).every((r) => r.status === "rejected")).toBe(true);
  expect(store.snapshot(now).vehicles).toEqual([]);
  db.exec("DROP TRIGGER fail");
  expect((await group()).every((r) => r.status === "fulfilled")).toBe(true);
  expect(store.snapshot(now).vehicles).toHaveLength(3);
});

test("a queued reading must still belong to its assignment when the batch runs", async () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const [unit] = roadService(network, 1, 100).senders;
  for (const id of ["first", "second"]) store.saveVehicle({ ...unit.vehicle, id }, true, now);
  const { token } = store.addDevice("gps", "first", now);
  const revision = `"${store.fleet(now).devices[0].revision}"`;
  const send = telemetryWriter(store);
  const fix = { ...sample(unit, now), deviceId: "gps" };
  const queued = send(fix, token, now, revision);
  store.updateDevice("gps", "second", true, now, revision);
  const next = `"${store.fleet(now).devices[0].revision}"`;
  const results = await Promise.allSettled([queued, send(fix, token, now, next)]);
  expect(results).toMatchObject([
    { status: "rejected", reason: { status: 409 } },
    { status: "fulfilled", value: "accepted" },
  ]);
  expect(store.snapshot(now).vehicles.map((v) => v.id)).toEqual(["second"]);
});
