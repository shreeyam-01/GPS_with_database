import { createApi } from "./api";
import { loadCatalogue, pilot } from "./catalogue";
import { settings } from "./config";
import { openDatabase } from "./database";
import { FleetStore } from "./fleet";
import { startMaintenance } from "./maintenance";
import { mountWeb } from "./responses";
import { runSimulator, simulate } from "./simulator";

function finish(code: number) {
  // Bun's watcher stays alive on an idle event loop. Let the dev launcher
  // stop Vite when the API shuts down or cannot bind its port.
  if (process.execArgv.includes("--watch")) process.exit(code);
  process.exitCode = code;
}

async function main() {
  process.umask(0o077);
  const args = process.argv.slice(2);
  if (args[0] === "--export-network" && args.length === 1) {
    console.log(JSON.stringify(pilot, null, 2));
    return;
  }
  if (args[0] === "--check-network" && args.length <= 2) {
    const index = await loadCatalogue(args[1] || process.env.NETWORK_PATH, false);
    console.log(
      `Valid ${index.source} catalogue: ${index.lines.size} route${index.lines.size === 1 ? "" : "s"}, ${index.stops.size} stops · ${index.version}`,
    );
    return;
  }
  if (args.some((arg) => !["--demo", "--api-only"].includes(arg))) {
    throw new Error(
      "Usage: aayo [--demo] [--api-only] | --check-network [file] | --export-network",
    );
  }
  const config = await settings(process.env, args.includes("--demo"));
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
    const app = createApi(store, config, Date.now, () => initialized && cleanup.ready());
    if (!args.includes("--api-only")) {
      try {
        await mountWeb(app, config.webRoot);
      } catch (error) {
        throw new Error(`Could not load ${config.webRoot}. Run bun run build first.`, {
          cause: error,
        });
      }
    }
    const units = config.demo ? simulate(network, config.size) : [];
    const server = Bun.serve({
      hostname: config.host,
      port: config.port,
      maxRequestBodySize: 8192,
      idleTimeout: 15,
      fetch: (req) => app.fetch(req),
    });
    let stopSimulator: (() => void) | undefined;
    try {
      if (config.demo) {
        store.provision(units);
        if (units.length)
          stopSimulator = await runSimulator(`http://${config.host}:${config.port}`, units);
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
    console.log(`Aayo · ${mode} · ${config.origin}`);
  } catch (error) {
    maintenance?.stop();
    db.close();
    throw error;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Server startup failed.");
  finish(1);
});
