import assert from "node:assert/strict";
import { join } from "node:path";

export const charts = join(import.meta.dir, "../../docs/benchmarks");
export type Row = Record<string, string>;
export type Trials = Record<string, Row>;

// Only identifiers, counts and measurements are allowed in these tables. Reject
// misplaced separators or quotes instead of shifting a column silently.
export async function readTable(name: string) {
  return parseTable(await Bun.file(join(charts, name)).text(), name);
}

export function parseTable(text: string, name: string) {
  const [header, ...lines] = text.replace(/\r?\n$/, "").split(/\r?\n/);
  const keys = header.split(",");
  assert(
    !text.includes('"') &&
      keys.every((key) => /^[a-zA-Z][a-zA-Z0-9_]*$/.test(key)) &&
      new Set(keys).size === keys.length &&
      lines.length,
    name,
  );
  return lines.map((line, i): Row => {
    const fields = line.split(",");
    assert.equal(fields.length, keys.length, `${name}:${i + 2}`);
    return Object.fromEntries(keys.map((k, j) => [k, fields[j]]));
  });
}

/** An empty cell is missing evidence, never a measured zero. */
export function metric(r: Row, key: string) {
  const n = Number(r[key]);
  assert(
    /^\d+(?:\.\d+)?$/.test(r[key]) && Number.isFinite(n),
    `${r.trial ?? "trial"}: invalid ${key}`,
  );
  return n;
}

function checkRecovery(row: Row, cycles: number) {
  const n = (key: string) => metric(row, key);
  const riders = n("riders");
  // One cold guest in 50, with the first guest rotating each cycle.
  let guests = 0;
  for (let cycle = 0; cycle < cycles; cycle++) {
    const offset = cycle * (riders + 1);
    guests += Math.ceil((offset + riders) / 50) - Math.ceil(offset / 50);
  }
  const first = Math.ceil(riders / 50);
  const patches = row.profile.includes("rename") ? riders - first : 0;
  const offload = row.profile.endsWith("offload") ? guests - Math.ceil(guests / 10) : 0;
  assert(
    n("guests") === guests &&
      n("guest_p95_ms") <= n("guest_max_ms") &&
      n("guest_requests") === guests * 11 - offload * 7 &&
      n("immutable_bytes") > 0 &&
      n("name_patches") === patches &&
      n("deltas") === n("reads") - riders + patches - (guests - first) &&
      n("first_Mbps") > 0 &&
      n("timed_Mbps") > 0 &&
      Math.max(n("first_Mbps"), n("timed_Mbps")) <= 1.01 * n("link_Mbps"),
    `Invalid recovery: ${row.trial}`,
  );
  if (row.profile.includes("edge")) {
    const bypass = row.profile.endsWith("bypass");
    assert(
      n("cache_hits") === (bypass ? 0 : 7 * (guests - 1)) &&
        n("cache_misses") === (bypass ? 0 : 7) &&
        n("bypasses") === (bypass ? guests * 7 : 0) &&
        n("hit_bytes") * guests === (bypass ? 0 : n("immutable_bytes") * (guests - 1)),
      `Invalid cache counts: ${row.trial}`,
    );
  }
}

/** Apply the same delivery, timing and resource gates to fresh and published rows. */
export function checkPass(row: Row) {
  const n = (key: string) => metric(row, key);
  const seconds = row.profile.endsWith("minute") ? 60 : 20;
  const reads = (n("riders") * seconds) / 5;
  assert(
    Number.isSafeInteger(n("riders")) &&
      n("riders") > 0 &&
      Number.isSafeInteger(n("gps")) &&
      n("initial_reads") === n("riders") &&
      n("initial_p95_ms") > 0 &&
      n("reads") === reads &&
      n("reports") === (n("gps") * seconds) / 10 &&
      n("gps") === n("matched") &&
      ["missed", "failed", "late", "throttles"].every((k) => n(k) === 0) &&
      ["pending", "warmup_pending"].every((k) => Number.isSafeInteger(n(k)) && n(k) <= 512) &&
      n("bun_pct") + n("proxy_pct") + n("generator_pct") > 0 &&
      n("total_pct") > 0 &&
      Math.max(n("total_pct"), n("warmup_pct")) <= 325 &&
      n("peak_MiB") > 0 &&
      n("peak_MiB") <= 3000 &&
      n("initial_bytes") > 0 &&
      n("poll_bytes") > 0 &&
      [64, 96].includes(n("http_limit")) &&
      (!row.new_connections ||
        (["nginx", "nginx-only"].includes(row.proxy) &&
          Number.isSafeInteger(n("new_connections")) &&
          n("new_connections") > 0)) &&
      n("elapsed_ms") >= seconds * 1000 - 1 &&
      n("get_p95_ms") <= 60 &&
      n("gps_p95_ms") <= 100 &&
      n("dispatch_p95_ms") <= 15 &&
      n("dispatch_p95_ms") <= n("dispatch_max_ms") &&
      n("dispatch_max_ms") <= 100,
    `Inconsistent pass: ${row.trial}`,
  );
  for (const side of ["get", "gps"]) {
    const [p50, p95, p99, max] = ["p50", "p95", "p99", "max"].map((k) => n(`${side}_${k}_ms`));
    assert(p50 <= p95 && p95 <= p99 && p99 <= max, `Invalid ${side} percentiles: ${row.trial}`);
  }
  if (row.link_Mbps) checkRecovery(row, seconds / 5);
  else assert.equal(n("deltas"), reads, `Incomplete deltas: ${row.trial}`);
}

function checkSingle(row: Row, repeat: boolean) {
  const n = (key: string) => metric(row, key);
  assert(
    (repeat
      ? ["ebe627f", "native", "ada2619"].includes(row.server) &&
        row.proxy === "nginx-only" &&
        n("new_connections") === 64
      : ["631371c", "offers"].includes(row.server)) &&
      ["nginx", "nginx-only"].includes(row.proxy) &&
      /^https-(mtls|grpc-preconnect(-shared)?(-minute)?)$/.test(row.profile) &&
      ["original", "reuse", "deadline"].includes(row.driver) &&
      (!row.profile.includes("-shared") || row.driver === "deadline") &&
      n("http_limit") === 64 &&
      !row.link_Mbps &&
      n("new_connections") >= (row.profile === "https-mtls" ? 1 : 64) &&
      n("proxy_RSS_KiB") > 0,
    `Unexpected single-proxy trial: ${row.trial}`,
  );
  if (row.result === "passed") assert(n("oldest_ms") < 18000, row.trial);
  else {
    const seconds = row.profile.endsWith("minute") ? 60 : 20;
    assert(
      n("reads") + n("missed") <= (n("riders") * seconds) / 5 &&
        n("reports") <= (n("gps") * seconds) / 10 &&
        n("pending") === 512,
      row.trial,
    );
  }
}

export async function trials(filename: "trials.csv" | "single-proxy.csv" | "bun-tools.csv") {
  const rows: Trials = Object.create(null) as Trials;
  for (const row of await readTable(filename)) {
    assert(row.trial && !rows[row.trial], `Missing or duplicate trial: ${row.trial}`);
    if (filename !== "trials.csv") checkSingle(row, filename === "bun-tools.csv");
    if (row.result === "passed") checkPass(row);
    else
      assert(row.result === "missed" && metric(row, "missed") > 0, `Unknown outcome: ${row.trial}`);
    rows[row.trial] = row;
  }
  return rows;
}
