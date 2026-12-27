import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { Network, Roster, Snapshot } from "../packages/transit/src/types";

const parent = resolve(".artifacts/portable", new Date().toISOString().slice(0, 10));
mkdirSync(parent, { recursive: true });
const dir = mkdtempSync(join(parent, "Aayo Demo "));
const name = process.platform === "win32" ? "Aayo-Demo.exe" : "Aayo-Demo";
const binary = join(dir, name);

async function run() {
  copyFileSync(resolve("dist", name), binary);
  const child = Bun.spawn([binary, "--no-browser"], {
    cwd: dir,
    env: {
      // A local demo must ignore inherited deployment settings.
      HOST: "0.0.0.0",
      APP_ORIGIN: "https://example.invalid",
      SIM_FLEET: "0",
      DB_PATH: "unexpected.sqlite",
      NETWORK_PATH: "missing.json",
      WEB_ROOT: "missing",
      HTTP_PROXY: "http://127.0.0.1:2",
      NO_PROXY: "",
      ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {}),
    },
    stdout: "pipe",
    stderr: "inherit",
  });
  const browserCheck = process.argv.includes("--browser");
  const timeout = setTimeout(() => child.kill("SIGKILL"), browserCheck ? 135_000 : 90_000);
  try {
    const reader = child.stdout.getReader();
    let line = "";
    const decode = new TextDecoder();
    while (!line.includes("\n")) {
      const { done, value } = await reader.read();
      if (done) throw new Error("No portable demo startup message.");
      line += decode.decode(value, { stream: true });
    }
    const origin = line.match(/530 simulated vehicles · (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    assert(origin, "Expected a private, simulated fleet.");
    async function get(path: string) {
      const res = await fetch(`${origin}${path}`, {
        redirect: "error",
        proxy: false,
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(res.status, 200, path);
      return res;
    }
    assert.deepEqual(await (await get("/healthz")).json(), { status: "ok", mode: "demo" });
    const network = (await (await get("/api/network")).json()) as Network;
    const live = async () => (await (await get("/api/live")).json()) as Snapshot;
    const first = await live();
    assert(network.demo && first.networkVersion === network.version);
    assert.equal(network.routes.length, 42);
    assert.equal(network.stops.length, 209);
    const roster = (await (await get("/api/services")).json()) as Roster;
    assert.equal(roster.vehicles.length, 530);
    assert.equal(new Set(roster.vehicles.map((v) => v.routeId)).size, network.routes.length);
    assert.equal(roster.vehicles.filter((v) => v.gps).length, 307);
    assert.equal(first.vehicles.length, 307);
    assert.equal(new Set(first.vehicles.map((v) => v.routeId)).size, 35);
    assert(first.vehicles.every((v) => v.simulated && v.unscheduled && !v.offRoute));
    const session = await fetch(`${origin}/api/session`, {
      method: "POST",
      proxy: false,
      verbose: false,
      redirect: "error",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "" }),
    });
    assert.equal(session.status, 200);
    await session.arrayBuffer();
    const root = resolve("frontend/dist");
    const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) =>
      entry.isFile(),
    );
    for (const entry of files) {
      const path = join(entry.parentPath, entry.name);
      const url = `/${relative(root, path).split(sep).join("/")}`;
      const bytes = await (await get(url)).bytes();
      assert(Bun.deepEquals(bytes, await Bun.file(path).bytes()), `Embedded file differs: ${url}`);
    }
    for (const url of [
      "/",
      "/admin",
      "/tracker",
      "/plan",
      "/routes",
      "/inbox",
      "/suggest",
      "/offline",
      "/fares",
      "/contribute",
      "/contributions",
      "/about",
      "/ne",
    ]) {
      const page = await get(url);
      assert(page.headers.get("Content-Type")?.startsWith("text/html"));
      await page.arrayBuffer();
    }
    // Allow the one-second snapshot cache and several staggered sender batches to pass.
    await Bun.sleep(2500);
    const second = await live();
    assert(second.vehicles.some((v, i) => v.distance !== first.vehicles[i].distance));
    assert(
      second.vehicles.every(
        (v, i) => v.id === first.vehicles[i].id && v.routeId === first.vehicles[i].routeId,
      ),
    );
    assert.deepEqual(readdirSync(dir), [name]);
    if (browserCheck) {
      const browser = Bun.spawn(["node", "tools/portable-browser.ts", origin], {
        stdout: "inherit",
        stderr: "inherit",
      });
      assert.equal(await browser.exited, 0, "Browser check failed");
    }
    console.log(
      `Standalone demo verified on ${process.platform}/${process.arch}: ${files.length} embedded files, local operator, 530 vehicles and 307 senders.`,
    );
  } finally {
    child.kill();
    await child.exited;
    clearTimeout(timeout);
  }
}

try {
  await run();
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
