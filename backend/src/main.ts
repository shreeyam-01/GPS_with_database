import { createApi } from "./api";
import { loadCatalogue, pilot } from "./catalogue";
import { settings } from "./config";
import { openDatabase } from "./database";
import { FleetStore } from "./fleet";
import { mountWeb } from "./responses";
import { runSimulator, simulate } from "./simulator";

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
  const store = new FleetStore(db, network);
  store.prune(Date.now());
  const app = createApi(store, config);
  if (!args.includes("--api-only")) {
    try {
      await mountWeb(app, config.webRoot);
    } catch (error) {
      db.close();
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
    db.close();
    throw error;
  }
  const timer = setInterval(() => store.prune(Date.now()), 3600_000);
  const shutdown = async () => {
    stopSimulator?.();
    clearInterval(timer);
    await server.stop();
    db.close();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  console.log(
    `Aayo · ${config.demo ? `demo · ${units.length} simulated vehicles` : "live GPS"} · ${config.origin}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Server startup failed.");
  process.exitCode = 1;
});
