import { join } from "node:path";
import { settings } from "./config";
import { start } from "./server";

/** A double-click demo can never select a real fleet or an external listener. */
async function demo() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== "--no-browser"))
    throw new Error("Usage: Aayo-Demo [--no-browser]");
  const web = join(import.meta.dir, "../../frontend/dist");
  const config = await settings({ WEB_ROOT: web, DB_PATH: ":memory:" }, true);
  const url = await start({ ...config, port: 0 });
  console.log("Open the local address above and select Watch a bus.");
  console.log("Keep this window open. Press Ctrl+C to stop and discard the demo fleet.");
  if (process.platform === "win32" && !args.length && process.env.SystemRoot) {
    try {
      const explorer = join(process.env.SystemRoot, "explorer.exe");
      Bun.spawn([explorer, url], { stdout: "ignore", stderr: "ignore" }).unref();
    } catch {
      console.warn("Copy the address above into Edge or Chrome.");
    }
  }
}

demo().catch((error) => {
  console.error(error instanceof Error ? error.message : "Aayo could not start.");
  process.exitCode = 1;
});
