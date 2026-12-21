import { expect, test } from "bun:test";
import { resolve } from "node:path";

const host = "127.0.0.1";
const main = resolve(import.meta.dir, "../src/main.ts");
const dev = resolve(import.meta.dir, "../../tools/dev.ts");

function watch(port: number) {
  return Bun.spawn([process.execPath, "--watch", main, "--demo", "--api-only"], {
    env: { HOST: host, PORT: String(port), DB_PATH: ":memory:", SIM_FLEET: "1", NETWORK_PATH: "" },
    stdout: "pipe",
    stderr: "pipe",
    // An idle watcher can outlive both its HTTP server and the test.
    timeout: 3500,
    killSignal: "SIGKILL",
  });
}

test("the watched demo exits on startup failure so Vite can stop too", async () => {
  const child = watch(0);
  const stderr = await new Response(child.stderr).text();
  expect(stderr).toContain("PORT must be an integer");
  expect(await child.exited).toBe(1);
});

test("the development UI needs a valid port separate from the API", () => {
  for (const port of ["0", "3000", "5174/path", "65536"]) {
    const child = Bun.spawnSync([process.execPath, dev, "--port", port], {
      env: { DB_PATH: ":memory:", SIM_FLEET: "0" },
      timeout: 2500,
    });
    expect(child.exitCode).toBe(1);
    expect(child.stderr.toString()).toContain("Usage: bun run dev");
  }
});

test("the watched demo releases the listener and exits on shutdown", async () => {
  const socket = Bun.serve({ hostname: host, port: 0, fetch: () => new Response() });
  const port = Number(socket.url.port);
  await socket.stop(true);
  const child = watch(port);
  try {
    const decoder = new TextDecoder();
    let output = "";
    for await (const chunk of child.stdout) {
      output += decoder.decode(chunk, { stream: true });
      if (output.includes("\n")) break;
    }
    expect(output).toContain(`demo · 1 simulated vehicle · http://${host}:${port}`);
    child.kill("SIGINT");
    expect(await child.exited).toBe(0);
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
  }
});
