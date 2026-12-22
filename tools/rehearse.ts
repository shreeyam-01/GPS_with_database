import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULT_DEMO_FLEET } from "../backend/src/config";
import { type Simulated, sample, simulate } from "../backend/src/simulator";
import {
  type Direction,
  departures,
  directRoutes,
  FRESH_MS,
  indexNetwork,
  metres,
  type Snapshot,
  type Telemetry,
  type TrackedVehicle,
  type TransitIndex,
} from "../packages/transit/src";
import { check, isolated, live, type RequestApi, signIn } from "./live-server";

// This client owns the schedule. The compiled live server receives only
// normal operator registrations and authenticated GPS requests on loopback.
const count = DEFAULT_DEMO_FLEET;
const groups = 50;
const stepMs = 200;
type Reports = Map<string, Telemetry>;

async function batches(units: Simulated[], run: (unit: Simulated) => Promise<void>) {
  for (let i = 0; i < units.length; i += 12) {
    await Promise.all(units.slice(i, i + 12).map(run));
  }
}

async function provision(request: RequestApi, index: TransitIndex) {
  const empty = (await (await request("/api/live")).json()) as Snapshot;
  check(empty.vehicles.length === 0, "Expected a new, empty live fleet");
  const admin = await signIn(request);
  const units = simulate({ ...index, demo: true }, count);
  for (const [i, unit] of units.entries()) {
    const number = String(i + 1).padStart(4, "0");
    unit.vehicle.id = `trial-${number}`;
    unit.vehicle.name = `Test ${number}`;
    unit.deviceId = `gps-${number}`;
  }
  await batches(units, async (unit) => {
    const device = { id: unit.deviceId, vehicleId: unit.vehicle.id };
    const added = await request("/api/admin/vehicles", 201, unit.vehicle, admin.headers);
    await added.arrayBuffer();
    const response = await request("/api/admin/devices", 201, device, admin.headers);
    const { token } = (await response.json()) as { token: string };
    check(typeof token === "string" && token.length === 43, "Missing GPS credential");
    unit.token = token;
  });
  check(new Set(units.map((u) => u.token)).size === count, "Device credentials must be unique");
  const routes = new Set(units.map((u) => u.vehicle.routeId));
  check(routes.size === index.lines.size, "Missing route assignments");
  console.log(`Registered ${count} synthetic devices on ${routes.size} fixed routes in live mode.`);
  return { units, session: admin.headers };
}

async function send(request: RequestApi, units: Simulated[], reports: Reports) {
  await batches(units, async (unit) => {
    const fix = sample(unit, Date.now());
    const response = await request("/api/telemetry", 202, fix, {
      Authorization: `Bearer ${unit.token}`,
    });
    check(((await response.json()) as { status: string }).status === "accepted", "Fix not stored");
    reports.set(unit.vehicle.id, fix);
  });
}

type Coverage = {
  previous: Map<string, Direction>;
  turns: Set<string>;
  boardings: Set<string>;
};

// Live devices receive no schedule data. Check the public match against
// the sender's original schedule, including at bends and terminal turns.
function checkPosition(unit: Simulated, row: TrackedVehicle, coverage?: Coverage) {
  const { cycle, segments, line } = unit.schedule;
  const time = (row.recordedAt / 1000 + unit.offset) % cycle;
  const leg = segments.find((s) => time < s.end);
  check(leg, "Missing scheduled leg");
  const fraction = (time - leg.start) / (leg.end - leg.start);
  const expected = leg.from + (leg.to - leg.from) * fraction;
  check(
    row.direction === leg.direction && Math.abs(row.distance - expected) < 0.05,
    `Wrong direction or distance on ${row.routeId} for ${row.id}`,
  );
  if (!coverage) return;
  const previous = coverage.previous.get(row.id);
  coverage.previous.set(row.id, row.direction);
  if (previous && previous !== row.direction) {
    check(
      row.speed === 0 && (leg.from === 0 || leg.from === line.length),
      `Missed a terminal wait on ${row.routeId} for ${row.id}`,
    );
    coverage.turns.add(`${row.id}:${row.direction}`);
  }
  if (row.speed === 0 && leg.from === leg.to) {
    coverage.boardings.add(`${row.id}:${row.direction}:${leg.from}`);
  }
}

async function verify(
  request: RequestApi,
  index: TransitIndex,
  units: Simulated[],
  reports: Reports,
  coverage?: Coverage,
) {
  const response = await request("/api/live", 200, undefined, { "Accept-Encoding": "gzip" });
  check(response.headers.get("Content-Encoding") === "gzip", "Uncompressed snapshot");
  const snapshot = (await response.json()) as Snapshot;
  check(snapshot.networkVersion === index.version, "Unexpected network version");
  const byId = new Map(snapshot.vehicles.map((v) => [v.id, v]));
  check(snapshot.vehicles.length === count && byId.size === count, "Incomplete public fleet");
  for (const unit of units) {
    const { vehicle } = unit;
    const fix = reports.get(vehicle.id);
    const row = byId.get(vehicle.id);
    check(
      row &&
        fix &&
        row.simulated === false &&
        row.offRoute === false &&
        row.routeId === vehicle.routeId &&
        row.name === vehicle.name &&
        row.recordedAt === Date.parse(fix.recordedAt) &&
        row.point[0] === fix.longitude &&
        row.point[1] === fix.latitude &&
        row.speed === fix.speedKmph &&
        row.heading === fix.headingDegrees &&
        !("departAt" in row || "deviceId" in row || "token" in row),
      "Public position or assignment differs from the last accepted report",
    );
    checkPosition(unit, row, coverage);
  }
  return snapshot;
}

function snapshotFile(action: "backup" | "restore", from: string, to: string) {
  const child = Bun.spawnSync(
    [process.execPath, "--no-env-file", resolve("tools/backup.ts"), action, from, to],
    { env: {}, stdout: "ignore", stderr: "ignore", timeout: 15_000 },
  );
  check(child.success, `SQLite ${action} failed`);
}

async function rehearse(dir: string, full: boolean) {
  // Allow three minutes beyond the longest circuit, including new corridors.
  let rounds = 6;
  const backup = join(dir, "backup.sqlite");
  const restored = join(dir, "restored");
  const reports: Reports = new Map();
  const saved: Reports = new Map();
  const { units, session, index } = await live(dir, async (request, network) => {
    check(network.source === "pilot", "Expected the bundled pilot");
    const index = indexNetwork(network);
    const { units, session } = await provision(request, index);
    const coverage: Coverage = { previous: new Map(), turns: new Set(), boardings: new Set() };
    const expected = units.reduce((n, u) => n + 2 * (u.schedule.line.stops.length - 1), 0);
    if (full) {
      const minutes = Math.ceil(Math.max(...units.map((u) => u.schedule.cycle)) / 60) + 3;
      rounds = minutes * 6;
      console.log(`Full drive: ${minutes} minutes, ${expected} scheduled boarding positions.`);
    }
    await send(request, units, reports);
    const first = await verify(request, index, units, reports, coverage);
    const initial = new Map(first.vehicles.map((v) => [v.id, v.point]));
    const moved = new Set<string>();
    const buckets = Array.from({ length: groups }, () => [] as Simulated[]);
    for (const [i, unit] of units.entries()) buckets[i % groups].push(unit);
    // Leave more than the per-device 250 ms minimum after the warm-up.
    let due = performance.now() + 2 * stepMs;
    let oldest = 0;
    for (let round = 1; round <= rounds; round++) {
      for (const bucket of buckets) {
        await Bun.sleep(Math.max(0, Math.ceil(due - performance.now())));
        due = Math.max(due + stepMs, performance.now() + stepMs / 2);
        await send(request, bucket, reports);
      }
      const { time, vehicles } = await verify(request, index, units, reports, coverage);
      for (const row of vehicles) {
        const point = initial.get(row.id);
        if (point && metres(point, row.point) > 1) moved.add(row.id);
        oldest = Math.max(oldest, time - row.recordedAt);
      }
      check(oldest < FRESH_MS, "GPS readings went stale during the drive");
      const board = departures(index, vehicles, time);
      const options = directRoutes(index, board, "koteshwor", "tinkune");
      check(
        options.length === 6 && options.some((option) => option.rides.length),
        "Expected six direct services and a timed departure at Koteshwor",
      );
      if (!full) {
        console.log(`Cycle ${round}/${rounds}: ${moved.size} vehicles have moved over one metre.`);
      } else if (round === 1 || round % 30 === 0) {
        console.log(
          `Cycle ${round}/${rounds}: ${coverage.boardings.size}/${expected} boarding positions.`,
        );
      }
      // The restored feed must still be inside the five-minute expiry window.
      if (round === rounds - 3) {
        snapshotFile("backup", join(dir, "live.sqlite"), backup);
        for (const [id, fix] of reports) saved.set(id, fix);
        console.log("Online backup verified. Continuing to send GPS reports.");
      }
    }
    check(moved.size === count, "Some vehicles never moved");
    if (full) {
      check(coverage.turns.size === count * 2, "Missing a turn at one or more terminals");
      check(coverage.boardings.size === expected, "Missing one or more scheduled stops");
      console.log(`All ${count} vehicles turned at both ends and served every scheduled stop.`);
    }
    console.log(`Oldest reading at cycle boundaries: ${oldest} ms.`);
    return { units, session, index };
  });

  for (const [directory, expected] of [
    [dir, reports],
    [restored, saved],
  ] as const) {
    if (directory === restored) {
      mkdirSync(restored);
      snapshotFile("restore", backup, join(restored, "live.sqlite"));
    }
    await live(directory, async (request) => {
      await request("/api/admin/fleet", 401, undefined, session);
      await verify(request, index, units, expected);
      // Clear the device rate limit and the one-second public snapshot cache.
      await Bun.sleep(1050);
      const fresh: Reports = new Map();
      await send(request, units, fresh);
      await verify(request, index, units, fresh);
    });
    console.log(
      `${directory === restored ? "Restore" : "Restart"}: all fixes and senders verified.`,
    );
  }
  console.log(`Passed: ${count * (rounds + 3)} accepted reports. No external service was used.`);
}

await isolated("rehearsal", rehearse, "--full");
