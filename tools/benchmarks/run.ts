import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Report } from "./capacity";
import { checkPass } from "./trials";

const stream = "https-grpc-preconnect";
const nginx = "--nginx-only";
const split = "--nginx";
const small = [10, 100, 1000];
type Proxy = typeof nginx | typeof split | "--direct";
export type Trial = [riders: number, gps: number, profile: string, proxy?: Proxy, mbps?: number];

function riderRamp(proxy: Proxy): Trial[] {
  return [...small, 10000, 60000, 120000, 140000, 160000, 180000, 200000].map((n) => [
    n,
    300,
    stream,
    proxy,
  ]);
}

function edits(riders: number, gps: number, link: number, ...profiles: string[]): Trial[] {
  return profiles.map((profile) => [riders, gps, `https-${profile}`, split, link]);
}

export const series: Record<string, Trial[]> = {
  single: [
    ...small.map((n): Trial => [n, n, stream, nginx]),
    [1000, 300, "https-mtls", nginx],
    [20000, 2000, stream, nginx],
    ...[60000, 120000, 160000].map((n): Trial => [n, 300, stream, nginx]),
  ],
  shared: [...small, 60000, 120000, 160000, 170000].map((n) => [n, 300, `${stream}-shared`, nginx]),
  fleet: [...small, 2000, 5000, 10000].map((n) => [1000, n, stream, nginx]),
  dense: [1000, 20000, 30000, 40000].map((n) => [n, 2000, stream, nginx]),
  // Require a short pass before both full minutes at each record load.
  sustained: (
    [
      [170000, 300, `${stream}-shared`],
      [40000, 2000, stream],
    ] as const
  ).flatMap(([r, g, p]) =>
    [p, `${p}-minute`, `${p}-minute`].map((profile): Trial => [r, g, profile, nginx]),
  ),
  together: small.map((n) => [n, n, stream, split]),
  tls: [...small, 60000, 120000].flatMap((r): Trial[] => [
    [r, 300, stream],
    [r, 300, stream, split],
    [r, 300, stream, "--direct"],
  ]),
  riders: riderRamp(split),
  direct: riderRamp("--direct"),
  streams: [10, 100, 300, 1000, 2000, 5000, 10000].map((g) => [1000, g, stream, split]),
  minute: [
    [120000, 300],
    [20000, 2000],
  ].flatMap(([r, g]): Trial[] => [
    [r, g, `${stream}-minute`, split],
    [r, g, `${stream}-minute`, "--direct"],
  ]),
  gps: [10, 100, 300, 1000, 2000, 10000, 40000, 50000].map((g) => [1000, g, "spread"]),
  edits: [
    ...[
      [1000, 300, 500],
      [10000, 300, 500],
      [3000, 2000, 500],
      [20000, 300, 1000],
      [6000, 2000, 1000],
    ].flatMap(([r, g, m]) => edits(r, g, m, "recovery", "rename")),
    ...[
      [18000, 300],
      [4000, 2000],
    ].flatMap(([r, g]) => edits(r, g, 500, "offload", "rename-offload")),
  ],
  cache: edits(15000, 300, 500, "recovery", "rename", "offload", "rename-offload"),
  edge: [
    ...[1000, 15000].flatMap((n) => edits(n, 300, 500, "edge-bypass", "edge", "rename-edge")),
    // Keep the likely overload last so it cannot skip smaller controls.
    ...edits(20000, 300, 500, "edge", "rename-edge", "edge-bypass"),
  ],
  lock: edits(20000, 300, 500, "edge", "edge-25ms", "edge-25ms", "edge"),
};

export function command([r, g, profile, proxy, mbps]: Trial) {
  return [
    "bun",
    "run",
    "capacity",
    String(r),
    String(g),
    profile,
    ...(mbps ? [String(mbps)] : []),
    ...(proxy ? [proxy] : []),
  ];
}

// Keep the existing passed.csv header order, including empty optional cells.
export function summary(d: Report) {
  const { arrivals: a, link, recovery } = d;
  const cache = a?.cache;
  return {
    riders: d.riders,
    gps: d.gps,
    profile: d.profile,
    proxy: d.riderProxy ?? "none",
    elapsed_ms: d.elapsedMs,
    http_limit: d.httpLimit,
    new_connections: d.newConnections,
    initial_reads: d.warmupMs.count,
    initial_p95_ms: d.warmupMs.p95,
    reads: d.pollMs.count,
    reports: d.uploadMs.count,
    missed: d.missed,
    failed: d.failed,
    late: d.late,
    get_p50_ms: d.pollMs.p50,
    get_p95_ms: d.pollMs.p95,
    get_p99_ms: d.pollMs.p99,
    get_max_ms: d.pollMs.max,
    gps_p50_ms: d.uploadMs.p50,
    gps_p95_ms: d.uploadMs.p95,
    gps_p99_ms: d.uploadMs.p99,
    gps_max_ms: d.uploadMs.max,
    dispatch_p95_ms: d.dispatchLagMs.p95,
    dispatch_max_ms: d.dispatchLagMs.max,
    bun_pct: d.cpuPct,
    proxy_pct: d.proxyPct ?? (d.riderProxy && d.riderProxy !== "direct" ? undefined : 0),
    generator_pct: d.driverPct,
    total_pct: d.groupPct,
    warmup_pct: d.warmupGroupPct,
    peak_MiB: d.peakMiB,
    proxy_RSS_KiB: d.proxyRssKiB,
    oldest_ms: d.oldest,
    warmup_pending: d.warmupPending,
    pending: d.maxPending,
    throttles: d.throttles + d.warmupThrottles,
    initial_bytes: d.bytesPerWarmupRead,
    poll_bytes: d.bytesPerPoll,
    body_Mbps: d.bodyMbps,
    br_saved_bytes: d.brotli.saved,
    br_smaller: d.brotli.reads,
    matched: d.database.matched,
    deltas: d.deltas,
    guest_requests: a?.extraReads,
    guests: a?.assetsMs.count,
    guest_p95_ms: a?.assetsMs.p95,
    guest_max_ms: a?.assetsMs.max,
    immutable_bytes: a?.immutableBytes,
    hit_bytes: cache?.hitBytes,
    cache_hits: cache?.hits,
    cache_misses: cache?.misses,
    bypasses: cache?.bypasses,
    max_hit_ms: cache?.maxHitMs,
    max_miss_ms: cache?.maxMissMs,
    link_Mbps: link?.mbps,
    first_Mbps: link?.firstMbps,
    timed_Mbps: link?.timedMbps,
    name_patches: recovery?.namePatches,
    first_get_p95_ms: recovery?.pollMs.p95,
  };
}

export function verify(data: Report, trial: Trial, pool?: string) {
  const [riders, gps, profile, flag, mbps] = trial;
  const proxy = profile.startsWith("https") ? (flag?.slice(2) ?? "caddy") : undefined;
  assert(
    data.riders === riders &&
      data.gps === gps &&
      data.profile === profile &&
      data.riderProxy === proxy &&
      data.link?.mbps === mbps,
    "Result does not match the requested workload.",
  );
  assert(
    data.httpLimit === Number(pool ?? 96) &&
      (pool === undefined
        ? data.newConnections === undefined
        : (pool === "64" || pool === "96") &&
          (flag === nginx || flag === split) &&
          Number.isSafeInteger(data.newConnections) &&
          (data.newConnections ?? 0) > 0),
    "Unexpected client pool or connection count.",
  );
  const seconds = profile.endsWith("-minute") ? 60 : 20;
  const reads = (riders * seconds) / 5;
  const guests = mbps ? reads / 50 : 0;
  assert(
    data.cadence === 10000 &&
      data.registered === Math.max(530, gps) &&
      data.dispatchLagMs.count === reads + (gps * seconds) / 10 + guests &&
      data.throttles === 0 &&
      data.warmupThrottles === 0 &&
      data.oldest >= 0 &&
      data.oldest < 18000 &&
      data.firstSeenMs.count + data.sharedMs.count === reads &&
      data.advanced === gps &&
      data.database.fixes === gps &&
      data.database.quickCheck === "ok",
    "Failed cadence, dispatch or database checks.",
  );
  if (mbps) {
    const skipped = profile.endsWith("offload") ? (guests - Math.ceil(guests / 10)) * 7 : 0;
    const a = data.arrivals;
    assert(
      a &&
        a.immutableBytes < a.extraBytes &&
        (a.offloadedReads ?? 0) === skipped &&
        data.recovery?.pollMs.count === riders &&
        data.recovery.guests === riders / 50,
      "Unexpected guest or edit response.",
    );
  }
  const row = summary(data);
  const cells = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v ?? "")]));
  checkPass({ ...cells, trial: command(trial).join(" ") });
  return row;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: {
      list: { type: "boolean" },
      steps: { type: "string" },
    },
  });
  const [name] = positionals;
  assert(
    positionals.length === 1 && Object.hasOwn(series, name),
    `Usage: bun tools/benchmarks/run.ts ${Object.keys(series).join("|")} [--steps N] [--list]`,
  );
  const steps = Number(values.steps ?? series[name].length);
  assert(Number.isSafeInteger(steps) && steps > 0, "--steps must be a positive integer");
  const pool = process.env.AAYO_NGINX_POOL;
  const root = join(import.meta.dir, "../..");
  let out = "";
  if (!values.list) {
    assert(
      name !== "sustained" || pool === "64",
      "The sustained comparison requires AAYO_NGINX_POOL=64.",
    );
    const parent = join(root, ".artifacts", "benchmarks", new Date().toISOString().slice(0, 10));
    mkdirSync(parent, { recursive: true });
    out = mkdtempSync(join(parent, `${name}-`));
    console.log(`Results: ${out}`);
  }
  for (const [i, trial] of series[name].slice(0, steps).entries()) {
    const args = command(trial);
    console.log(args.join(" "));
    if (values.list) continue;
    // The capacity launcher owns the cgroup. Save even incomplete warmups before stopping.
    const prefix = join(out, String(i + 1).padStart(2, "0"));
    const result = Bun.spawnSync([process.execPath, ...args.slice(1)], { cwd: root });
    await Bun.write(`${prefix}.log`, result.stderr);
    if (result.stdout.length) await Bun.write(`${prefix}.json`, result.stdout);
    assert(
      result.success && result.stderr.includes("status=0/SUCCESS"),
      `Stopped at step ${i + 1}. See ${prefix}.log`,
    );
    const row = verify(JSON.parse(result.stdout.toString()) as Report, trial, pool);
    assert(
      name !== "sustained" || row.new_connections === 64,
      "Expected exactly 64 rider connections.",
    );
    const header = i === 0 ? `${Object.keys(row).join(",")}\n` : "";
    appendFileSync(join(out, "passed.csv"), `${header}${Object.values(row).join(",")}\n`);
    console.log(
      `GET/GPS p95: ${row.get_p95_ms}/${row.gps_p95_ms} ms, group ${row.total_pct}%, peak ${row.peak_MiB} MiB`,
    );
  }
}
