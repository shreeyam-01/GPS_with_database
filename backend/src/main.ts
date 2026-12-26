import { loadCatalogue, pilot } from "./catalogue";
import { settings } from "./config";
import { practiceSettings } from "./practice";
import { finish, start } from "./server";

async function main() {
  if (process.platform !== "win32") process.umask(0o077);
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
  if (args.length === 1 && args[0] === "--practice") {
    await start(await practiceSettings(process.env));
    return;
  }
  if (args.some((arg) => !["--demo", "--api-only"].includes(arg))) {
    throw new Error(
      "Usage: aayo [--demo] [--api-only] | --practice | --check-network [file] | --export-network",
    );
  }
  const config = await settings(process.env, args.includes("--demo"));
  // Keep the optional transport out of the portable demo and the web build.
  const grpc = config.grpcPort ? (await import("./gps-rpc")).listen : undefined;
  await start(config, args.includes("--api-only"), grpc);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Server startup failed.");
  finish(1);
});
