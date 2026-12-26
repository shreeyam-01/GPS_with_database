import { createInterface } from "node:readline";
import { z } from "zod";
import { validateCatalogue } from "./catalogue";
import { driver, receiver } from "./road-service";
import {
  type ClientTLS,
  runSimulator,
  type Simulated,
  sample,
  schedule,
  stagger,
  transmit,
} from "./simulator";
import { identifier } from "./validation";

// Run against a dedicated test fleet. The worker never receives admin access.
// Stdin keeps tokens out of argv, logs, the web build and the process environment.
const input = z
  .strictObject({
    origin: z.string().url(),
    version: z.string().min(1),
    devices: z
      .array(
        z.strictObject({
          deviceId: identifier,
          routeId: identifier,
          token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
          revision: z
            .string()
            .regex(/^[a-f0-9]{32}$/)
            .optional(),
          resume: z
            .strictObject({
              distance: z.number().nonnegative(),
              direction: z.union([z.literal(1), z.literal(-1)]),
              recorded: z.number().int(),
            })
            .optional(),
        }),
      )
      .min(1)
      .max(2000),
  })
  .refine(
    ({ devices }) =>
      new Set(devices.map((d) => d.deviceId)).size === devices.length &&
      new Set(devices.map((d) => d.token)).size === devices.length,
  );
async function start() {
  const managed = process.argv[2] === "--managed";
  const commands = managed
    ? createInterface({ input: process.stdin })[Symbol.asyncIterator]()
    : undefined;
  const first = commands ? (await commands.next()).value : await Bun.stdin.text();
  if (!first) throw new Error();
  const { origin, version, devices } = input.parse(JSON.parse(first));
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    !(url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1"))
  )
    throw new Error();
  if (managed && url.hostname !== "127.0.0.1") throw new Error();
  const { GPS_CERT, GPS_KEY, GPS_CA, GPS_TRANSPORT = "json" } = process.env;
  if (GPS_TRANSPORT !== "json" && GPS_TRANSPORT !== "grpc") throw new Error();
  let tls: ClientTLS | undefined;
  if (GPS_CERT || GPS_KEY || GPS_CA) {
    if (!GPS_CERT || !GPS_KEY || url.protocol !== "https:") throw new Error();
    tls = {
      cert: await Bun.file(GPS_CERT).text(),
      key: await Bun.file(GPS_KEY).text(),
      ca: GPS_CA ? await Bun.file(GPS_CA).text() : undefined,
    };
  }
  if (GPS_TRANSPORT === "grpc" && (managed || !tls)) throw new Error();
  const response = await fetch(`${origin}/api/network`, {
    redirect: "error",
    proxy: false,
    verbose: false,
    tls,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error();
  const data = (await response.json()) as Record<string, unknown>;
  const network = validateCatalogue(
    { source: data.source, routes: data.routes, stops: data.stops },
    false,
  );
  if (data.demo !== false || data.version !== version || network.version !== version)
    throw new Error();
  if (managed && data.simulation !== true) throw new Error();
  let active = new Map<string, Simulated>();
  function fleet(devices: z.infer<typeof input>["devices"]) {
    const counts = new Map<string, number>();
    for (const { routeId } of devices) counts.set(routeId, (counts.get(routeId) ?? 0) + 1);
    const ranks = new Map<string, number>();
    const units = devices.map(({ deviceId, routeId, token, revision, resume }, i) => {
      const line = network.lines.get(routeId);
      if (!line) throw new Error();
      const rank = ranks.get(routeId) ?? 0;
      ranks.set(routeId, rank + 1);
      const previous = active.get(deviceId);
      if (
        previous &&
        previous.revision === revision &&
        previous.token === token &&
        previous.vehicle.routeId === routeId
      )
        return previous;
      const run = schedule(line);
      const unit: Simulated = {
        vehicle: { id: deviceId, name: deviceId, routeId },
        deviceId,
        token,
        revision,
        schedule: run,
        offset: (run.cycle * (rank + 0.5)) / (counts.get(routeId) ?? 1),
        departAt: () => undefined,
      };
      if (managed) receiver(unit, parseInt(deviceId.slice(-4), 16) || i, resume);
      else unit.reading = driver(unit, i);
      return unit;
    });
    active = new Map(units.map((u) => [u.deviceId, u]));
    return units;
  }
  const units = fleet(devices);
  if (commands) {
    const loop = stagger(origin, units);
    console.log(`Reporting: ${units.length} devices`);
    try {
      for (let cmd = await commands.next(); !cmd.done; cmd = await commands.next()) {
        const next = input.parse(JSON.parse(cmd.value));
        if (next.origin !== origin || next.version !== version) throw new Error();
        loop.replace(fleet(next.devices));
      }
    } finally {
      loop.stop();
    }
    return;
  }
  if (GPS_TRANSPORT === "grpc" && data.pairingOnly !== true) throw new Error();
  const gateway =
    GPS_TRANSPORT === "grpc" && tls
      ? (await import("./gps-client")).gateway(url, tls, units)
      : undefined;
  const halt = await runSimulator(origin, units, async (unit, time) => {
    if (!gateway) return transmit(origin, unit, time, tls);
    const fix = unit.reading ? unit.reading(time) : sample(unit, time);
    await gateway.report(unit, fix);
  }).catch((error) => {
    gateway?.close();
    throw error;
  });
  const stop = () => {
    halt();
    gateway?.close();
  };
  console.log(`Reporting: ${units.length} devices`);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
start().catch(() => {
  console.error(
    "GPS worker startup failed. Check origin, catalogue version, TLS and device assignments.",
  );
  process.exit(1);
});
