import { z } from "zod";
import { validateCatalogue } from "./catalogue";
import { driver } from "./road-service";
import { type ClientTLS, runSimulator, type Simulated, schedule } from "./simulator";
import { identifier } from "./validation";

// Run against a dedicated test fleet. The worker never receives admin access.
// Stdin keeps tokens out of argv, logs, the web build and the process environment.
const input = z.strictObject({
  origin: z.string().url(),
  version: z.string().min(1),
  devices: z
    .array(
      z.strictObject({
        deviceId: identifier,
        routeId: identifier,
        token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      }),
    )
    .min(1)
    .max(2000),
});
async function start() {
  const { origin, version, devices } = input.parse(JSON.parse(await Bun.stdin.text()));
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    !(url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1"))
  )
    throw new Error();
  if (
    new Set(devices.map((d) => d.deviceId)).size !== devices.length ||
    new Set(devices.map((d) => d.token)).size !== devices.length
  )
    throw new Error();
  const { GPS_CERT, GPS_KEY, GPS_CA } = process.env;
  let tls: ClientTLS | undefined;
  if (GPS_CERT || GPS_KEY || GPS_CA) {
    if (!GPS_CERT || !GPS_KEY || url.protocol !== "https:") throw new Error();
    tls = {
      cert: await Bun.file(GPS_CERT).text(),
      key: await Bun.file(GPS_KEY).text(),
      ca: GPS_CA ? await Bun.file(GPS_CA).text() : undefined,
    };
  }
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
  const counts = new Map<string, number>();
  for (const { routeId } of devices) counts.set(routeId, (counts.get(routeId) ?? 0) + 1);
  const ranks = new Map<string, number>();
  const units = devices.map(({ deviceId, routeId, token }, i) => {
    const line = network.lines.get(routeId);
    if (!line) throw new Error();
    const run = schedule(line);
    const rank = ranks.get(routeId) ?? 0;
    ranks.set(routeId, rank + 1);
    const unit: Simulated = {
      vehicle: { id: deviceId, name: deviceId, routeId },
      deviceId,
      token,
      schedule: run,
      offset: (run.cycle * (rank + 0.5)) / (counts.get(routeId) ?? 1),
      departAt: () => undefined,
    };
    unit.reading = driver(unit, i);
    return unit;
  });
  const stop = await runSimulator(origin, units, tls);
  console.log(`Reporting: ${units.length} devices`);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
start().catch(() => {
  console.error(
    "GPS worker startup failed. Check origin, catalogue version, TLS and device assignments.",
  );
  process.exitCode = 1;
});
