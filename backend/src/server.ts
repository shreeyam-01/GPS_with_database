import { createApi } from "./api";
import { loadCatalogue } from "./catalogue";
import type { Settings } from "./config";
import { openDatabase } from "./database";
import { FleetStore } from "./fleet";
import { startMaintenance } from "./maintenance";
import { mountWeb } from "./responses";
import { roadService } from "./road-service";
import { runSimulator } from "./simulator";
import { website } from "./website";

export function finish(code: number) {
  // Bun's watcher stays alive on an idle event loop. Let the dev launcher
  // stop Vite when the API shuts down or cannot bind its port.
  if (process.execArgv.includes("--watch")) process.exit(code);
  process.exitCode = code;
}

export async function start(config: Settings, apiOnly = false) {
  const network = await loadCatalogue(config.networkPath, config.demo);
  if (!config.demo && network.source === "pilot")
    console.warn(
      "Pilot routes, stops and fares are illustrative. Supply operator data via NETWORK_PATH before public service.",
    );
  const db = openDatabase(config.database, config.demo);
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
      maxRequestBodySize: 8192,
      idleTimeout: 15,
      fetch: (req) => app?.fetch(req) ?? new Response("Starting Aayo", { status: 503 }),
    });
    const local = `http://${config.host}:${server.port}`;
    // Only the self-contained, loopback-only demo asks the OS to pick a free port.
    const origin = config.port === 0 ? local : config.origin;
    let stopSimulator: (() => void) | undefined;
    try {
      const api = createApi(
        store,
        { ...config, origin },
        Date.now,
        () => initialized && cleanup.ready(),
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
      app = api;
      if (config.demo) {
        store.provision(units);
        if (senders.length) stopSimulator = await runSimulator(local, senders);
      }
    } catch (error) {
      await server.stop(true);
      throw error;
    }
    initialized = true;
    const shutdown = async () => {
      if (!initialized) return;
      initialized = false;
      cleanup.stop();
      stopSimulator?.();
      let code = 0;
      try {
        await server.stop();
      } catch {
        console.error("Server shutdown failed.");
        code = 1;
      } finally {
        db.close();
      }
      finish(code);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    const mode = config.demo
      ? `demo · ${units.length} simulated vehicle${units.length === 1 ? "" : "s"}`
      : "live GPS";
    console.log(`Aayo · ${mode} · ${origin}`);
    return origin;
  } catch (error) {
    maintenance?.stop();
    db.close();
    throw error;
  }
}
