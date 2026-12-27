// Alternate entry point for the loopback comparison only. The deployed CLI
// has no flag or environment variable that enables this listener.
import { settings } from "../../backend/src/config";
import { listen } from "../../backend/src/gps-rpc";
import { start } from "../../backend/src/server";

process.umask(0o077);
const config = await settings(process.env, false);
if (
  config.host !== "127.0.0.1" ||
  config.origin !== `https://127.0.0.1:${config.port}` ||
  config.database !== `${process.cwd()}/live.sqlite`
)
  throw new Error("Expected an isolated HTTPS trial on loopback.");
await start(config, false, listen, { cert: Bun.file("direct.crt"), key: Bun.file("direct.key") });
