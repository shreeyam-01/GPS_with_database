import { indexNetwork } from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { createApi } from "./api";
import { settings } from "./config";
import { openDatabase } from "./database";
import { FleetStore } from "./fleet";
import { mountWeb } from "./responses";
import { runSimulator, simulate } from "./simulator";

async function main() {
  process.umask(0o077);
  const args = process.argv.slice(2);
  if (args.some((arg) => !["--demo", "--api-only"].includes(arg))) {
    throw new Error("Usage: aayo [--demo] [--api-only]");
  }
  const config = await settings(process.env, args.includes("--demo"));
  const network = indexNetwork({ routes, stops, demo: config.demo });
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
