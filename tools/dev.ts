import { spawn } from "bun";

const api = spawn([process.execPath, "--watch", "backend/src/main.ts", "--demo", "--api-only"], {
  env: { ...process.env, PORT: "3000", APP_ORIGIN: "http://127.0.0.1:5173" },
  stdout: "inherit",
  stderr: "inherit",
});
const web = spawn([process.execPath, "run", "--cwd", "frontend", "dev"], {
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
