// Compare the cost of serving a prepared update. No GPS or SQLite in this test.
import { renameSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { check, isolated } from "../../live-server";
import { bounded, budget, httpConcurrency, round, summary } from "../host";
import { riderConnections, riderProxy } from "../nginx";
import { directCertificate } from "../tls";

const rate = 12_000;
const now = () => performance.now();
const input = process.env.AAYO_CAPACITY;
if (!input) {
  const kind = Bun.argv[2];
  if (Bun.argv.length !== 3 || (kind !== "bun" && kind !== "go")) {
    console.error("Usage: bun tools/benchmarks/fixed/run.ts bun|go");
    process.exit(1);
  }
  process.env.AAYO_NGINX_POOL = "64";
  await bounded(import.meta.path, `fixed:${kind}:--nginx`);
}

await isolated("capacity", async (dir) => {
  const usage = budget();
  const kind = input?.match(/^fixed:(bun|go):--nginx$/)?.[1];
  check(kind && process.env.BUN_CONFIG_MAX_HTTP_REQUESTS === "64", "Invalid fixed-frame setup.");
  const file = Bun.file(join(dir, "..", "frame.json"));
  check(await file.exists(), "Run bun run capacity:replay --frame first.");
  const frame: { request: Record<string, string>; headers: Record<string, string>; body: string } =
    await file.json();
  const body = Buffer.from(frame.body, "base64");
  check(body.length && frame.request["Aayo-Base"] && frame.headers.etag, "Missing replay data.");
  const binary = resolve(`dist/fixed-${kind}`);
  check(await Bun.file(binary).exists(), `Build dist/fixed-${kind} first.`);
  const app = Bun.spawn([binary], {
    cwd: resolve(dir, ".."),
    env: { GOMAXPROCS: "4" },
    stdout: "pipe",
    stderr: "ignore",
  });
  try {
    const port = Number(new TextDecoder().decode((await app.stdout.getReader().read()).value));
    check(Number.isInteger(port) && port > 1024 && port < 65536, "Invalid upstream.");
    const ca = directCertificate(dir);
    for (const ext of ["crt", "key"])
      renameSync(join(dir, `direct.${ext}`), join(dir, `loopback.${ext}`));
    const socket = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
    const origin = `https://127.0.0.1:${socket.port}`;
    await socket.stop(true);
    const proxy = riderProxy(dir, origin, `http://127.0.0.1:${port}`);
    try {
      const url = `${origin}/api/live`;
      const options = { tls: { ca }, proxy: false, redirect: "error", decompress: false } as const;
      async function read() {
        const start = now();
        const res = await fetch(url, {
          ...options,
          headers: frame.request,
          signal: AbortSignal.timeout(4000),
        });
        const data = await res.bytes();
        check(
          res.status === 200 &&
            res.headers.get("etag") === frame.headers.etag &&
            Number(res.headers.get("content-length")) === data.length &&
            body.equals(data),
          "Unexpected frame.",
        );
        return now() - start;
      }
      const until = now() + 4000;
      for (;;) {
        check(proxy.exitCode === null && now() < until, "nginx startup failed.");
        const res = await fetch(url, {
          ...options,
          headers: frame.request,
          signal: AbortSignal.timeout(1000),
        }).catch(() => undefined);
        if (res) {
          check(res.ok && body.equals(await res.bytes()), "Incorrect first response.");
          for (const [k, v] of Object.entries(frame.headers))
            check(res.headers.get(k) === v, `Unexpected ${k} header.`);
          break;
        }
        await Bun.sleep(50);
      }
      unlinkSync(join(dir, "loopback.key"));
      const miss = await fetch(url, {
        ...options,
        headers: { ...frame.request, "Aayo-Base": "missing" },
        signal: AbortSignal.timeout(4000),
      });
      check(miss.status === 404, "Unexpected base accepted.");
      await miss.arrayBuffer();
      await Promise.all(Array.from({ length: httpConcurrency }, read));
      for (const seconds of [3, 20]) {
        const n = seconds * rate;
        const pending = new Set<Promise<void>>();
        const latency = new Float64Array(n);
        const lag = new Float64Array(n);
        let complete = 0;
        let missed = 0;
        let failed = 0;
        let peak = 0;
        let i = 0;
        const before = usage(app.pid, proxy.pid);
        const start = now();
        while (i < n && failed + missed <= 20) {
          const delay = now() - (start + (1000 * i) / rate);
          if (delay < 0) {
            await Bun.sleep(Math.ceil(-delay));
            continue;
          }
          lag[i++] = delay;
          if (delay > 100 || pending.size >= 512) {
            missed++;
            continue;
          }
          const task = read()
            .then((ms) => {
              latency[complete++] = ms;
            })
            .catch(() => {
              failed++;
            })
            .finally(() => pending.delete(task));
          pending.add(task);
          peak = Math.max(peak, pending.size);
        }
        await Promise.all(pending);
        if (!missed) await Bun.sleep(Math.max(0, start + 1000 * seconds - now()));
        const after = usage(app.pid, proxy.pid);
        const elapsed = (after.at - before.at) / 1000;
        const row = {
          kind,
          rate,
          seconds,
          elapsed,
          complete,
          missed,
          failed,
          peak,
          lag: summary(lag.subarray(0, i)),
          get: summary(latency.subarray(0, complete)),
          connections: riderConnections(dir),
          throttles: after.throttles - before.throttles,
          appPct: round(((after.cpu - before.cpu) * 100) / elapsed),
          proxyPct: round(((after.proxy - before.proxy) * 100) / elapsed),
          driverPct: round(((after.driver - before.driver) * 100) / elapsed),
          groupPct: round((after.groupUs - before.groupUs) / 1e4 / elapsed),
          peakMiB: round(after.peakMiB),
          appMiB: round(after.rssKiB / 1024),
          bytes: body.length,
        };
        console.log(JSON.stringify(row));
        check(
          complete === n &&
            !missed &&
            !failed &&
            elapsed >= seconds - 0.001 &&
            !row.throttles &&
            row.groupPct < 325 &&
            row.peakMiB < 3000 &&
            row.lag.p95 !== null &&
            row.lag.p95 < 15 &&
            row.get.p95 !== null &&
            row.get.p95 < 60 &&
            row.connections === 64,
          "Fixed-frame comparison failed.",
        );
      }
    } finally {
      proxy.kill();
      await proxy.exited;
    }
  } finally {
    app.kill();
    await app.exited;
  }
});
