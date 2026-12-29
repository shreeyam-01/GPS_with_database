// Node 24. Compare two trusted web builds against the same frozen demo positions.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, constants } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "@playwright/test";

assert.equal(process.argv.length, 3, "Usage: node tools/benchmarks/browser.mjs PREVIOUS_DIST");
const before = resolve(process.argv[2]);
const after = resolve("frontend/dist");
assert.notEqual(before, after);
await Promise.all([before, after].map((dir) => access(join(dir, "index.html"))));
await access("./dist/aayo", constants.X_OK);
const host = "127.0.0.1";
const port = "29656";
const baseURL = `http://${host}:${port}`;

async function sample(browser, dir, snapshot) {
  const page = await browser.newPage({
    baseURL,
    locale: "en-US",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.name));
    await page.route("**/*", async (route) => {
      const request = route.request();
      const { origin, pathname, search } = new URL(request.url());
      if (origin !== baseURL || request.method() !== "GET" || search) {
        errors.push("Unexpected request");
        return route.abort();
      }
      if (pathname === "/api/live") return route.fulfill({ json: snapshot });
      if (pathname === "/api/network" || pathname === "/api/session") return route.continue();
      if (pathname === "/") return route.fulfill({ path: join(dir, "index.html") });
      if (/^\/(?:assets\/)?[\w-][\w.-]*$/.test(pathname))
        return route.fulfill({ path: join(dir, pathname) });
      errors.push("Unexpected path");
      return route.abort();
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator(".map-bus").first().waitFor();
    await page.locator(".search-trigger").click();
    await page.getByRole("searchbox").waitFor();
    const result = await page.evaluate(async () => {
      await document.fonts.ready;
      const field = document.querySelector("dialog input");
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const change = (text) => {
        set.call(field, text);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      };
      async function frames() {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      }
      const readings = [];
      for (const query of ["B१२", "demo-०००१"]) {
        change("");
        await frames();
        let text = "";
        for (const char of query) {
          const start = performance.now();
          text += char;
          change(text);
          await Promise.resolve();
          const sync = performance.now() - start;
          await frames();
          const secondFrame = performance.now() - start;
          const rows = Array.from(
            document.querySelectorAll("dialog .list-row"),
            (r) => r.dataset.item,
          );
          readings.push({ first: text.length === 1, sync, secondFrame, rows });
        }
      }
      return { readings, last: document.querySelector("dialog .list-row")?.textContent };
    });
    assert.match(result.last, /KTM 0001/);
    assert.deepEqual(errors, []);
    return result.readings;
  } finally {
    await page.close();
  }
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const i = sorted.length / 2;
  return Number(((sorted[i - 1] + sorted[i]) / 2).toFixed(2));
}

async function compare(browser, snapshot) {
  const samples = { before: [], after: [] };
  for (let pair = 0; pair < 6; pair++) {
    const order = pair % 2 ? ["after", "before"] : ["before", "after"];
    const ids = [];
    for (const key of order) {
      const readings = await sample(browser, key === "before" ? before : after, snapshot);
      samples[key].push(...readings);
      ids.push(readings.map((r) => r.rows));
    }
    assert.deepEqual(ids[0], ids[1], "Displayed results or ranking changed");
  }
  for (const [build, readings] of Object.entries(samples)) {
    assert.equal(readings.length, 72);
    console.log(
      JSON.stringify({
        vehicles: snapshot.vehicles.length,
        build,
        firstKeyMs: median(readings.filter((r) => r.first).map((r) => r.sync)),
        laterKeyMs: median(readings.filter((r) => !r.first).map((r) => r.sync)),
        secondFrameMs: median(readings.map((r) => r.secondFrame)),
      }),
    );
  }
}

const server = spawn("./dist/aayo", ["--demo"], {
  env: {
    HOST: host,
    PORT: port,
    APP_ORIGIN: baseURL,
    DB_PATH: ":memory:",
    WEB_ROOT: after,
    SIM_FLEET: "2000",
    SIM_GPS_PERCENT: "100",
    SIM_GAPS: "0",
  },
  stdio: ["ignore", "pipe", "ignore"],
});
const exited = once(server, "exit");
try {
  const lines = createInterface({ input: server.stdout });
  const [banner] = await Promise.race([
    once(lines, "line", { signal: AbortSignal.timeout(15000) }),
    exited.then(() => []),
  ]);
  assert.ok(banner?.endsWith(baseURL), "Expected a fresh local demo server");
  const response = await fetch(`${baseURL}/api/live`, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  assert.ok(response.ok);
  const snapshot = await response.json();
  assert.equal(snapshot.vehicles.length, 2000);
  const browser = await chromium.launch();
  try {
    for (const n of [300, 2000])
      await compare(browser, { ...snapshot, vehicles: snapshot.vehicles.slice(0, n) });
  } finally {
    await browser.close();
  }
} finally {
  if (server.exitCode === null) server.kill();
  await exited;
}
