import { randomBytes } from "node:crypto";
import type {
  Fleet,
  PairedSender,
  PairingCode,
  Session,
  Snapshot,
  Telemetry,
} from "../packages/transit/src/types";
import { check, isolated, launch, live, operator, type RequestApi, signIn } from "./live-server";

const rider = { username: "mock_rider", password: randomBytes(32).toString("base64url") };
const bus = { id: "mock-bus", name: "Mock Bus", routeId: "B1" };
const device = { id: "mock-gps", vehicleId: bus.id };
const revision = "X-Aayo-Preference-Revision";

async function snapshot(request: RequestApi, fix: Telemetry) {
  const read = async () => (await (await request("/api/live")).json()) as Snapshot;
  let { vehicles } = await read();
  // Reports may arrive during the public snapshot's one-second cache window.
  if (vehicles[0]?.recordedAt !== Date.parse(fix.recordedAt)) {
    await Bun.sleep(1050);
    vehicles = (await read()).vehicles;
  }
  const [row] = vehicles;
  check(
    vehicles.length === 1 &&
      row.id === bus.id &&
      row.name === bus.name &&
      row.routeId === bus.routeId &&
      row.simulated === false &&
      row.recordedAt === Date.parse(fix.recordedAt) &&
      row.point[0] === fix.longitude &&
      row.point[1] === fix.latitude,
    "Anonymous snapshot did not match the live fix",
  );
}

async function report(request: RequestApi, token: string, latitude: number) {
  const fix: Telemetry = {
    deviceId: device.id,
    recordedAt: new Date().toISOString(),
    latitude,
    longitude: 85.31622,
    speedKmph: 17,
    headingDegrees: 175,
  };
  await request("/api/telemetry", 401, fix);
  const response = await request("/api/telemetry", 202, fix, { Authorization: `Bearer ${token}` });
  check(((await response.json()) as { status: string }).status === "accepted", "Fix not accepted");
  await snapshot(request, fix);
  return fix;
}

await isolated("live-smoke", async (dir) => {
  await launch(dir, "no-password");
  const state = await live(dir, async (request) => {
    const notices = await (await request("/licenses.txt")).text();
    const license = await Bun.file("LICENSE").text();
    check(notices.startsWith(`${license}\n# Third-party notices\n`), "Missing Aayo license");
    for (const credit of [
      "Lucide Icons",
      "Inter Project",
      "Noto Project",
      "Tailwind Labs",
      "Meta Platforms",
      "Tanner Linsley",
      "Jake Archibald",
      "Filip Skokan",
      "Project Nayuki",
    ])
      check(notices.includes(credit), `Missing browser notice: ${credit}`);
    await request("/api/session", 401, { username: operator.username, password: "" });
    const admin = await signIn(request);
    await request("/api/admin/vehicles", 201, bus, admin.headers);
    const created = await request("/api/admin/devices", 201, device, admin.headers);
    const { token } = (await created.json()) as { token: string };
    check(typeof token === "string" && token.length === 43, "Missing device token");

    const account = await signIn(request, rider, true);
    await request("/api/admin/fleet", 403, undefined, account.headers);
    const preferences = { ...account.user.preferences, saved: [`line:${bus.routeId}`] };
    const saved = await request("/api/preferences", 200, preferences, {
      ...account.headers,
      "X-Aayo-User": rider.username,
      [revision]: account.user.preferenceRevision,
    });
    const updated = saved.headers.get(revision);
    check(updated && updated !== account.user.preferenceRevision, "Preference revision unchanged");
    const fix = await report(request, token, 27.70615);
    return { cookies: [admin.headers, account.headers], updated, token, fix, sent: Date.now() };
  });

  await launch(dir, "demo");
  await live(dir, async (request) => {
    for (const headers of state.cookies) {
      const session = (await (
        await request("/api/session", 200, undefined, headers)
      ).json()) as Session;
      check(session.authenticated === false && session.user === null, "Session survived restart");
    }
    await snapshot(request, state.fix);
    const { user } = await signIn(request, rider);
    check(
      user.preferenceRevision === state.updated &&
        user.preferences.saved[0] === `line:${bus.routeId}`,
      "Saved line did not survive restart",
    );
    const admin = await signIn(request);
    const fleet = (await (
      await request("/api/admin/fleet", 200, undefined, admin.headers)
    ).json()) as Fleet;
    const [gps] = fleet.devices;
    check(
      fleet.vehicles.length === 1 &&
        fleet.devices.length === 1 &&
        gps.id === device.id &&
        gps.vehicleId === bus.id &&
        gps.enabled &&
        !gps.simulated,
      "Unexpected fleet after restart",
    );
    // The per-device 250 ms minimum interval also survives a fast restart.
    await Bun.sleep(Math.max(0, state.sent + 250 - Date.now()));
    const prior = await report(request, state.token, 27.70595);
    const path = `/api/admin/devices/${device.id}/pair`;
    const headers = { "If-Match": `"${gps.revision}"` };
    const account = await signIn(request, rider);
    await request(path, 403, {}, { ...headers, ...account.headers });
    const issued = await request(path, 200, {}, { ...headers, ...admin.headers });
    const { code } = (await issued.json()) as PairingCode;
    const connection = await request("/api/sender/pair", 200, { code });
    const sender = (await connection.json()) as PairedSender;
    check(
      !sender.demo && sender.vehicle.id === bus.id && sender.route.code === "B1",
      "Wrong pairing",
    );
    await request("/api/sender/pair", 401, { code });
    await request("/api/telemetry", 401, prior, { Authorization: `Bearer ${state.token}` });
    const current = await report(request, sender.token, 27.70585);
    const key = { Authorization: `Bearer ${sender.token}` };
    await request("/api/sender/stop", 200, { deviceId: device.id }, key);
    await request("/api/telemetry", 401, current, key);
  });
  console.log(
    "Live smoke passed: mode safety, fleet, rider preferences, telemetry, restart and pairing.",
  );
});
