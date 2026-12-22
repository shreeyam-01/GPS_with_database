import { spawn } from "bun";

const args = process.argv.slice(2);
const port = args.length ? args[1] : "5173";
if (
  (args.length && (args.length !== 2 || args[0] !== "--port")) ||
  !/^[1-9]\d{0,4}$/.test(port) ||
  Number(port) > 65535 ||
  port === "3000"
) {
  console.error("Usage: bun run dev [--port 5173] (1–65535; 3000 is reserved for the API)");
  process.exit(1);
}

const api = spawn([process.execPath, "--watch", "backend/src/main.ts", "--demo", "--api-only"], {
  env: { ...process.env, PORT: "3000", APP_ORIGIN: `http://127.0.0.1:${port}` },
  stdout: "inherit",
  stderr: "inherit",
});
const web = spawn([process.execPath, "run", "--cwd", "frontend", "dev", "--port", port], {
  stdout: "inherit",
  stderr: "inherit",
});
function stop() {
  api.kill();
  web.kill();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
const code = await Promise.race([api.exited, web.exited]);
stop();
process.exitCode = code;
