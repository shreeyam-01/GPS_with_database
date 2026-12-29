import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { cpus, release } from "node:os";
import { resolve } from "node:path";
import { FRESH_MS, type Snapshot } from "../../packages/transit/src/types";

const host = "127.0.0.1";
const fleet = 600;
const rate = 60;
const live = "/api/live";
const now = () => performance.now();
const round = (n: number) => Math.round(n * 100) / 100;

async function request(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    headers: { "Accept-Encoding": "gzip" },
    redirect: "error",
    proxy: false,
    decompress: false,
    signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]),
  });
  const body = await response.bytes();
  const encoding = response.headers.get("content-encoding") ?? "identity";
  const length = response.headers.get("content-length");
  if (response.status !== 200 || !body.length || (length && Number(length) !== body.length))
    throw new Error(`${url}: HTTP ${response.status}, ${body.length} bytes, length ${length}`);
  return { body, encoding };
}

async function readFleet(origin: string, signal: AbortSignal) {
  const { body, encoding } = await request(origin + live, signal);
  if (encoding !== "gzip") throw new Error("Expected gzip on /api/live");
  const snapshot: Snapshot = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(body)));
  const at = Date.now();
  const fixes = new Map<string, number>();
  let oldestMs = 0;
  for (const { id, recordedAt } of snapshot.vehicles) {
    const age = at - recordedAt;
    if (!id || !Number.isSafeInteger(recordedAt) || age < 0 || age > FRESH_MS)
      throw new Error(`Invalid or stale fix for ${id}: ${age} ms`);
    oldestMs = Math.max(oldestMs, age);
    fixes.set(id, recordedAt);
  }
  if (fixes.size !== fleet || snapshot.vehicles.length !== fleet)
    throw new Error(`Expected ${fleet} distinct vehicles, saw ${fixes.size}`);
  return { fixes, oldestMs, bytes: body.length, encoding };
}

async function runReads(origin: string, signal: AbortSignal, seconds: number) {
  const samples: number[] = [];
  const pending = new Set<Promise<void>>();
  let missed = 0;
  let failures = 0;
  let firstError: string | undefined;
  let oldestMs = 0;
  let first: Map<string, number> | undefined;
  let last: Map<string, number> | undefined;
  async function sample() {
    const sent = now();
    try {
      const result = await readFleet(origin, signal);
      samples.push(now() - sent);
      oldestMs = Math.max(oldestMs, result.oldestMs);
      first ??= result.fixes;
      last = result.fixes;
    } catch (error) {
      failures++;
      firstError ??= String(error);
    }
  }

  // Absolute slots: never replay a backlog if the driver falls behind.
  const start = now();
  const scheduled = rate * seconds;
  for (let i = 0; i < scheduled; i++) {
    const due = start + (i * 1000) / rate;
    while (now() < due) await Bun.sleep(Math.ceil(due - now()));
    signal.throwIfAborted();
    if (now() >= due + 1000 / rate || pending.size >= 8) {
      missed++;
      continue;
    }
    const job = sample().finally(() => pending.delete(job));
    pending.add(job);
  }
  await Bun.sleep(Math.max(0, start + seconds * 1000 - now()));
  await Promise.all(pending);
  const elapsedMs = now() - start;
  samples.sort((a, b) => a - b);
  const percentile = (p: number) =>
    samples.length ? round(samples[Math.ceil(samples.length * p) - 1]) : null;
  let updated = 0;
  for (const [id, time] of first ?? []) if ((last?.get(id) ?? 0) > time) updated++;
  return {
    seconds,
    elapsedMs: round(elapsedMs),
    scheduled,
    missed,
    failures,
    firstError,
    successful: samples.length,
    successfulPerSecond: round((samples.length * 1000) / elapsedMs),
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    oldestMs,
    updated,
  };
}

function usage(pid: number) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    const status = readFileSync(`/proc/${pid}/status`, "utf8");
    return {
      at: now(),
      ticks: Number(fields[11]) + Number(fields[12]),
      rssKiB: Number(status.match(/VmRSS:\s+(\d+)/)?.[1]),
      peakKiB: Number(status.match(/VmHWM:\s+(\d+)/)?.[1]),
    };
  } catch {
    return null;
  }
}

async function benchmark(dir: string) {
  const socket = Bun.serve({ hostname: host, port: 0, fetch: () => new Response() });
  const port = String(socket.port);
  await socket.stop(true);
  const origin = `http://${host}:${port}`;
  const ticks =
    process.platform === "linux" && Bun.which("getconf")
      ? Number(Bun.spawnSync(["getconf", "CLK_TCK"]).stdout.toString())
      : 0;
  const controller = new AbortController();
  const { signal } = controller;
  const interrupt = () => controller.abort(new Error("Benchmark interrupted"));
  const start = now();
  const child = Bun.spawn(["./dist/aayo", "--demo"], {
    env: {
      HOST: host,
      PORT: port,
      APP_ORIGIN: origin,
      SIM_FLEET: String(fleet),
      SIM_GPS_PERCENT: "100",
      SIM_GAPS: "0",
      WEB_ROOT: "frontend/dist",
      DB_PATH: `${dir}/demo.sqlite`,
    },
    stdout: "pipe",
    stderr: "inherit",
  });
  const deadline = setTimeout(() => controller.abort(new Error("Startup timed out")), 15000);
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  void child.exited.then((code) => controller.abort(new Error(`Server exited (${code})`)));
  try {
    const ready = async () => {
      const decoder = new TextDecoder();
      let text = "";
      for await (const chunk of child.stdout) {
        text += decoder.decode(chunk, { stream: true });
        if (text.includes(`${fleet} simulated vehicles · ${origin}`)) return;
      }
      throw new Error("Server closed stdout before readiness");
    };
    await Promise.race([
      ready(),
      new Promise<never>((_, reject) =>
        signal.addEventListener(
          "abort",
          () =>
            reject(signal.reason instanceof Error ? signal.reason : new Error("Benchmark aborted")),
          { once: true },
        ),
      ),
    ]);
    const initial = await readFleet(origin, signal);
    const startupMs = round(now() - start);
    clearTimeout(deadline);
    const transfers = [{ path: live, encoding: initial.encoding, bytes: initial.bytes }];
    const layers = (await readdir("frontend/dist/assets"))
      .filter((file) => /^(valley|streets|local|detail)-[a-f0-9]{16}\.json$/.test(file))
      .sort()
      .map((file) => `/assets/${file}`);
    for (const path of ["/api/network", ...layers, "/valley.json", "/streets.json", "/"]) {
      const { body, encoding } = await request(origin + path, signal);
      transfers.push({ path, encoding, bytes: body.length });
    }
    const warmup = await runReads(origin, signal, 5);
    const before = usage(child.pid);
    const measured = await runReads(origin, signal, 15);
    const after = usage(child.pid);
    signal.throwIfAborted();
    const cpuSeconds = before && after && ticks > 0 ? (after.ticks - before.ticks) / ticks : null;
    return {
      environment: {
        bun: Bun.version,
        os: `${process.platform} ${release()}`,
        cpu: cpus()[0]?.model,
      },
      fleet,
      freshMs: FRESH_MS,
      targetPerSecond: rate,
      startupMs,
      transfers,
      warmup,
      measured,
      server: {
        cpuSeconds,
        cpuPercentOfOneCore:
          before && after && cpuSeconds !== null
            ? round((cpuSeconds * 100000) / (after.at - before.at))
            : null,
        rssKiB: after?.rssKiB ?? null,
        lifetimePeakKiB: after?.peakKiB ?? null,
      },
    };
  } finally {
    clearTimeout(deadline);
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
    if (child.exitCode === null) child.kill("SIGTERM");
    const force = setTimeout(() => child.kill("SIGKILL"), 5000);
    const code = await child.exited;
    clearTimeout(force);
    if (code !== 0) {
      console.error(`Server exited with code ${code}`);
      process.exitCode = 1;
    }
  }
}

const root = resolve(".artifacts/benchmark", new Date().toISOString().slice(0, 10));
await mkdir(root, { recursive: true });
const dir = await mkdtemp(`${root}/run-`);
try {
  const result = await benchmark(dir);
  console.log(JSON.stringify(result, null, 2));
  if (result.warmup.failures || result.measured.failures || result.measured.updated !== fleet)
    process.exitCode = 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}
