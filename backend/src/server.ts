import { createApi } from "./api";
import { loadCatalogue, validateCatalogue } from "./catalogue";
import type { Settings } from "./config";
import { practiceCatalogue } from "./corridors";
import { openDatabase } from "./database";
import { FleetStore } from "./fleet";
import { startMaintenance } from "./maintenance";
import { PracticeWorker } from "./practice";
import { mountWeb } from "./responses";
import { roadService } from "./road-service";
import { runSimulator } from "./simulator";
import { telemetryWriter } from "./telemetry";
import { website } from "./website";

export function finish(code: number) {
  // Bun's watcher stays alive on an idle event loop. Let the dev launcher
  // stop Vite when the API shuts down or cannot bind its port.
  if (process.execArgv.includes("--watch")) process.exit(code);
  process.exitCode = code;
}

export async function start(
  config: Settings,
  apiOnly = false,
  grpc?: typeof import("./gps-rpc").listen,
  tls?: { cert: Bun.BunFile; key: Bun.BunFile },
) {
  if (
    config.practice &&
    (config.host !== "127.0.0.1" ||
      config.origin !== `http://127.0.0.1:${config.port}` ||
      !config.passwordHash ||
      config.demo)
  )
    throw new Error("Practice mode requires password-protected loopback.");
  const network = config.practice
    ? validateCatalogue(practiceCatalogue(), false)
    : await loadCatalogue(config.networkPath, config.demo);
  if (config.practice) network.simulation = true;
  if (!config.demo && !config.practice && network.source === "pilot")
    console.warn(
      "Pilot routes, stops and fares are illustrative. Supply operator data via NETWORK_PATH before public service.",
    );
  const db = openDatabase(config.database, config.demo, !!config.practice);
  let maintenance: ReturnType<typeof startMaintenance> | undefined;
  try {
    const store = new FleetStore(db, network);
    const cleanup = startMaintenance(store);
    maintenance = cleanup;
    // The simulator needs the HTTP listener for its first round of reports.
    // Advertise readiness only after the complete fleet has checked in.
    let initialized = false;
    const { registered: units, senders } = config.demo
      ? roadService(network, config.size, config.gpsPercent, config.scheduled, config.gaps)
      : { registered: [], senders: [] };
    let app: ReturnType<typeof createApi> | undefined;
    const server = Bun.serve({
      hostname: config.host,
      port: config.port,
      tls,
      maxRequestBodySize: 8192,
      idleTimeout: 15,
      fetch: (req) => {
        if (config.practice && req.headers.get("host") !== `127.0.0.1:${config.port}`)
          return new Response(null, { status: 403 });
        return app?.fetch(req) ?? new Response("Starting Aayo", { status: 503 });
      },
    });
    const local = `http://${config.host}:${server.port}`;
    // Only the self-contained, loopback-only demo asks the OS to pick a free port.
    const origin = config.port === 0 ? local : config.origin;
    let stopSimulator: (() => void) | undefined;
    let worker: PracticeWorker | undefined;
    let ingest: Bun.Server<unknown> | undefined;
    let stopGrpc: (() => Promise<void>) | undefined;
    try {
      if (config.practice) worker = new PracticeWorker(store, origin, config.practice);
      const write = telemetryWriter(store);
      const api = createApi(
        store,
        { ...config, origin },
        Date.now,
        () => initialized && cleanup.ready(),
        worker,
        write,
      );
      await website(api, network, origin);
      if (!apiOnly) {
        try {
          await mountWeb(api, config.webRoot);
        } catch (error) {
          throw new Error(`Could not load ${config.webRoot}. Run bun run build first.`, {
            cause: error,
          });
        }
      }
      if (api.gps && config.gpsPort) {
        // Private upstream for the client-authenticated GPS site only.
        ingest = Bun.serve({
          hostname: "127.0.0.1",
          port: config.gpsPort,
          maxRequestBodySize: 8192,
          idleTimeout: 15,
          fetch: api.gps.fetch,
        });
      }
      if (config.grpcPort) {
        if (!ingest || !grpc) throw new Error("GPS gRPC requires the private GPS listener.");
        stopGrpc = (await grpc(config.grpcPort, write)).stop;
      }
      app = api;
      worker?.sync();
      if (config.demo) {
        store.provision(units);
        if (senders.length) stopSimulator = await runSimulator(local, senders);
      }
    } catch (error) {
      worker?.stop();
      await Promise.all([server.stop(true), ingest?.stop(true), stopGrpc?.()]);
      throw error;
    }
    initialized = true;
    const shutdown = async () => {
      if (!initialized) return;
      initialized = false;
      cleanup.stop();
      stopSimulator?.();
      worker?.stop();
      let code = 0;
      try {
        await Promise.all([server.stop(), ingest?.stop(), stopGrpc?.()]);
      } catch {
        console.error("Server shutdown failed.");
        code = 1;
      } finally {
        db.close();
      }
      finish(code);
    };
    const onSignal = () => {
      void shutdown().catch(() => {
        console.error("Server cleanup failed.");
        finish(1);
      });
    };
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
    const mode = config.demo
      ? `demo · ${units.length} simulated vehicle${units.length === 1 ? "" : "s"}`
      : config.practice
        ? "local · shared GPS simulation"
        : "live GPS";
    console.log(`Aayo · ${mode} · ${origin}`);
    return origin;
  } catch (error) {
    maintenance?.stop();
    db.close();
    throw error;
  }
}
