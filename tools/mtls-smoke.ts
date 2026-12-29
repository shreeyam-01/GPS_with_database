import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { parseArgs } from "node:util";
import type { Fleet, Network, Snapshot } from "../packages/transit/src";
import { check, client, live, type RequestApi, signIn, withDirectory } from "./live-server";
import { listeners, withSites } from "./mtls-proxy";

const binary = resolve("dist/aayo-gps");
const keys = { GPS_CERT: "worker.crt", GPS_KEY: "worker.key", GPS_CA: "loopback.crt" };
const routeId = "B1";
const point = { latitude: 27.70615, longitude: 85.31622 };
type Admin = { Cookie: string };

async function register(call: RequestApi, admin: Admin, n: number) {
  const id = `bus${n}`;
  const deviceId = `gps${n}`;
  await call("/api/admin/vehicles", 201, { id, name: `Test ${n}`, routeId }, admin);
  const response = await call("/api/admin/devices", 201, { id: deviceId, vehicleId: id }, admin);
  const { token } = (await response.json()) as { token: string };
  return { deviceId, routeId, token };
}

function refused(dir: string, config: object, tls: boolean) {
  const child = Bun.spawnSync([binary], {
    cwd: dir,
    env: { ...(tls && keys), GPS_TRANSPORT: "grpc" },
    stdin: Buffer.from(JSON.stringify(config)),
    timeout: 12_000,
  });
  check(
    child.exitCode === 1 &&
      child.stderr.includes("GPS worker startup failed") &&
      !child.stdout.length,
    "Expected the worker to refuse an unavailable transport.",
  );
}

async function send(dir: string, call: RequestApi, config: object, grpc: boolean) {
  const child = Bun.spawn([binary], {
    cwd: dir,
    env: { ...keys, ...(grpc && { GPS_TRANSPORT: "grpc" }) },
    stdin: Buffer.from(JSON.stringify(config)),
    stdout: "pipe",
    stderr: "ignore",
    timeout: 15_000,
  });
  try {
    const lines = createInterface({ input: Readable.from(child.stdout) });
    const first = await lines[Symbol.asyncIterator]().next();
    check(first.value?.includes("Reporting: 1 devices"), "GPS worker startup failed.");
    const { vehicles } = (await (await call("/api/live")).json()) as Snapshot;
    check(
      grpc
        ? vehicles.some((v) => v.id === "bus3")
        : vehicles.length === 1 && vehicles[0].id === "bus1",
      "Worker report missing from the rider feed.",
    );
  } finally {
    child.kill("SIGTERM");
    check((await child.exited) === 0, "Worker did not shut down cleanly.");
  }
}

/** A separate implementation compiles the public .proto. Only temporary device
 * tokens cross stdin; operator credentials stay in the Bun process. */
async function interop(
  dir: string,
  port: string,
  call: RequestApi,
  gps: RequestApi,
  admin: Admin,
  reload?: () => Promise<void>,
) {
  const { deviceId, token } = await register(call, admin, 2);
  const python = Bun.which("python3");
  check(python, "The independent client requires Python with grpcio-tools.");
  const child = Bun.spawn([python, "-I", "-B", resolve("tools/grpc-interop.py")], {
    cwd: dir,
    env: { HOME: dir },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
    timeout: 40_000,
  });
  const lines = createInterface({ input: Readable.from(child.stdout) })[Symbol.asyncIterator]();
  async function exchange(text: string) {
    await child.stdin.write(`${text}\n`);
    await child.stdin.flush();
    const event = await lines.next();
    check(!event.done, "Generated gRPC client failed. Check the grpcio-tools installation.");
    return event.value;
  }
  try {
    const start = Number(await exchange(JSON.stringify({ port, token, reload: !!reload })));
    check(Number.isSafeInteger(start) && start > 0, "Expected the gRPC receipt time.");
    const fix = { deviceId, ...point, speedKmph: 0, headingDegrees: 0, accuracyM: 8.25 };
    const retry = await gps(
      "/api/telemetry",
      202,
      { ...fix, recordedAt: new Date(start).toISOString() },
      {
        Authorization: `Bearer ${token}`,
      },
    );
    check((await retry.json()).status === "duplicate", "JSON retry changed the latest fix.");
    if (reload) {
      check((await exchange("ok")) === "reload", "Expected an open Track stream.");
      await reload();
      await gps("/api/network");
    }
    check((await exchange("ok")) === "pair", "Missing receipt on the original stream.");
    const fleet = (await (await call("/api/admin/fleet", 200, undefined, admin)).json()) as Fleet;
    const revision = fleet.devices.find((d) => d.id === deviceId)?.revision;
    check(revision, "Missing assignment.");
    const code = await call(
      `/api/admin/devices/${deviceId}/pair`,
      200,
      {},
      { ...admin, "If-Match": `"${revision}"` },
    );
    const phone = await call("/api/sender/pair", 200, { code: (await code.json()).code });
    const paired = (await phone.json()).token as string;
    await child.stdin.write(`${paired}\n`);
    await child.stdin.end();
    check((await child.exited) === 0, "Expected phone handover to retire hardware access.");
    await call(
      "/api/telemetry",
      202,
      { ...fix, recordedAt: new Date().toISOString() },
      {
        Authorization: `Bearer ${paired}`,
      },
    );
    console.log(
      "gRPC passed: generated client, receipts, validation, JSON retry and phone handover.",
    );
  } finally {
    if (child.exitCode === null) child.kill();
    await child.exited;
  }
}

async function policies(dir: string, call: RequestApi, gps: RequestApi, single: boolean) {
  const network = (await (await gps("/api/network")).json()) as Network;
  check(
    network.pairingOnly && Bun.deepEquals(network, await (await call("/api/network")).json()),
    "Wrong GPS catalogue.",
  );
  await gps("/api/admin/fleet", 404);
  await gps("/api/telemetry", 404);
  await gps("/api/telemetry", 401, {});
  if (single) {
    await gps("/api/network", 404, {});
    await gps("/aayo.gps.v1.Telemetry/Track", 404, {});
    await call("/aayo.gps.v1.Telemetry/Track", 404, { test: true });
    const log = () => Bun.file(join(dir, "access.log")).size;
    const before = log();
    await gps("/api/telemetry", 413, "x".repeat(8191));
    await gps("/api/network");
    check(log() === before, "GPS requests in rider log.");
  }
  return network.version;
}

const { values: options } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    grpc: { type: "boolean" },
    nginx: { type: "boolean" },
    "nginx-only": { type: "boolean" },
  },
});
const single = !!options["nginx-only"];
const grpc = !!options.grpc;
const mode = single ? "nginx-only" : options.nginx ? "nginx" : "caddy";
process.umask(0o077);
await withDirectory("mtls", async (dir) => {
  check(!(single && options.nginx), "Choose --nginx or --nginx-only.");
  const ports = await listeners(grpc);
  const { origin, ingest } = ports;
  await live(
    dir,
    async (_local, _network, upstream) => {
      await withSites(dir, ports, upstream, mode, async ({ tls, reload }) => {
        const call = client(origin, origin, { ca: tls.ca });
        const gps = client(ingest, origin, tls);
        const version = await policies(dir, call, gps, single);
        const { headers: admin } = await signIn(call);
        if (reload) {
          await call("/api/telemetry", 413, "x".repeat(8191));
          const { headers } = await call("/api/live?check=private");
          check(
            headers.get("Cache-Control") === "no-store" &&
              headers.get("Referrer-Policy") === "no-referrer" &&
              headers.has("Content-Security-Policy"),
            "Missing privacy headers.",
          );
        }
        const unit = await register(call, admin, 1);
        const auth = { Authorization: `Bearer ${unit.token}` };
        const fix = {
          deviceId: unit.deviceId,
          ...point,
          speedKmph: 17,
          headingDegrees: 175,
          recordedAt: new Date().toISOString(),
        };
        await call("/api/telemetry", 401, fix, auth);
        await gps("/api/telemetry", 401, fix, {
          Authorization: `Bearer ${randomBytes(32).toString("base64url")}`,
        });
        await call("/api/sender/verify", 403, { deviceId: unit.deviceId }, auth);
        const config = { origin: ingest, version, devices: [unit] };
        refused(dir, config, false);
        if (!grpc) refused(dir, config, true);
        await send(dir, call, config, false);
        console.log("mTLS passed: client certificate, token policy and compiled worker delivery.");
        if (grpc) {
          await send(dir, call, { ...config, devices: [await register(call, admin, 3)] }, true);
          await interop(dir, new URL(ingest).port, call, gps, admin, single ? reload : undefined);
        }
        if (reload) {
          if (!single || !grpc) await reload();
          await call("/api/admin/fleet", 200, undefined, admin);
          await gps("/api/network");
          const log = await Bun.file(join(dir, "access.log")).text();
          check(
            log
              .trim()
              .split("\n")
              .every((line) => /^\d+ \d+(\.\d+)? \d+(\.\d+)?$/.test(line)),
            "Unexpected rider log fields.",
          );
          console.log(
            "nginx passed: privacy, body limits, certificate reload, rollback, HTTP/2 and session.",
          );
        }
      });
    },
    ports,
  );
});
