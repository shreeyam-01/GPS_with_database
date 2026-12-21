import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import type {
  Fleet,
  Network,
  PairedSender,
  PairingCode,
  Session,
  Snapshot,
  Telemetry,
} from "../packages/transit/src/types";

const executable = resolve("dist/aayo");
const web = resolve("frontend/dist");
const host = "127.0.0.1";
const operator = { username: "admin", password: randomBytes(32).toString("base64url") };
const rider = { username: "mock_rider", password: randomBytes(32).toString("base64url") };
const bus = { id: "mock-bus", name: "Mock Bus", routeId: "B1" };
const device = { id: "mock-gps", vehicleId: bus.id };
const revision = "X-Aayo-Preference-Revision";

class SmokeFailure extends Error {}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new SmokeFailure(message);
}

async function launch(dir: string, mode: "live" | "no-password" | "demo") {
  // The CLI requires a nonzero port. Wait for the child's own listening message
  // before sending credentials in case another process claims the released port.
  const reservation = Bun.serve({ hostname: host, port: 0, fetch: () => new Response() });
  const port = String(reservation.port);
  const origin = `http://${host}:${port}`;
  await reservation.stop(true);
  const child = Bun.spawn([executable, ...(mode === "demo" ? ["--demo"] : [])], {
    cwd: dir,
    env: {
      HOST: host,
      PORT: port,
      APP_ORIGIN: origin,
      WEB_ROOT: web,
      DB_PATH: join(dir, "live.sqlite"),
      SIM_FLEET: "0",
      ...(mode === "live" ? { ADMIN_PASSWORD: operator.password } : {}),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const errors = new Response(child.stderr).text();
  const timeout = setTimeout(() => child.kill("SIGKILL"), 15_000);
  try {
    if (mode !== "live") {
      const reason = mode === "demo" ? "require separate databases" : "Set ADMIN_PASSWORD";
      check(
        (await child.exited) === 1 && (await errors).includes(reason),
        `Expected startup refusal: ${reason}`,
      );
      return;
    }
    let banner = "";
    const decoder = new TextDecoder();
    const reader = child.stdout.getReader();
    while (!banner.includes("\n")) {
      const { done, value } = await reader.read();
      check(!done, "Live startup failed. Check the compiled server and frontend build.");
      banner += decoder.decode(value, { stream: true });
    }
    check(banner.includes(`live GPS · ${origin}`), "Unexpected server mode or origin");
    return { origin, child };
  } catch (error) {
    child.kill("SIGKILL");
    await child.exited;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function client(origin: string) {
  return async function request(
    path: string,
    status = 200,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const response = await fetch(origin + path, {
      method: body === undefined ? "GET" : path === "/api/preferences" ? "PUT" : "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Origin: origin, "Content-Type": "application/json", ...headers },
      redirect: "error",
      keepalive: false,
      signal: AbortSignal.timeout(5000),
    });
    check(response.status === status, `${path}: expected ${status}, got ${response.status}`);
    return response;
  };
}

type RequestApi = ReturnType<typeof client>;

async function live<T>(dir: string, run: (request: RequestApi) => Promise<T>) {
  const server = await launch(dir, "live");
  check(server, "Live process missing");
  const { child, origin } = server;
  try {
    const request = client(origin);
    const health = (await (await request("/healthz")).json()) as { status: string; mode: string };
    check(health.status === "ok" && health.mode === "live", "Expected healthy live server");
    check((await request("/")).headers.get("Content-Type")?.includes("text/html"), "Missing UI");
    const notices = await (await request("/licenses.txt")).text();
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
    const network = (await (await request("/api/network")).json()) as Network;
    check(network.demo === false, "Network marked as demo");
    return await run(request);
  } finally {
    child.kill("SIGTERM");
    const timeout = setTimeout(() => child.kill("SIGKILL"), 5000);
    const code = await child.exited;
    clearTimeout(timeout);
    check(code === 0, "Live server did not shut down cleanly");
  }
}

async function signIn(request: RequestApi, credentials: typeof rider, register = false) {
  const response = await request(register ? "/api/register" : "/api/session", 200, credentials);
  const Cookie = response.headers.get("Set-Cookie")?.split(";")[0];
  const session = (await response.json()) as Session;
  const role = credentials === operator ? "admin" : "user";
  check(Cookie && session.authenticated && session.demoLogin === false, "Expected live session");
  check(
    session.user?.role === role && session.user.username === credentials.username,
    "Wrong account",
  );
  return { headers: { Cookie }, user: session.user };
}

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

async function smoke(dir: string) {
  await launch(dir, "no-password");
  const state = await live(dir, async (request) => {
    await request("/api/session", 401, { username: operator.username, password: "" });
    const admin = await signIn(request, operator);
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
    const admin = await signIn(request, operator);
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
}

const parent = resolve(".artifacts/live-smoke", new Date().toISOString().slice(0, 10));
mkdirSync(parent, { recursive: true });
const dir = mkdtempSync(join(parent, "run-"));
try {
  await smoke(dir);
  console.log(
    "Live smoke passed: mode safety, fleet, rider preferences, telemetry, restart and pairing.",
  );
} catch (error) {
  // Never print request bodies, headers, child output or raw exceptions.
  console.error(
    error instanceof SmokeFailure ? error.message : "Live smoke failed. Check both builds.",
  );
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
