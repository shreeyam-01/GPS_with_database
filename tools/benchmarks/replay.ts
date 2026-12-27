import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { brotliCompress, brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { createApi } from "../../backend/src/api";
import { pilot, validateCatalogue } from "../../backend/src/catalogue";
import { settings } from "../../backend/src/config";
import { openDatabase } from "../../backend/src/database";
import { FleetStore } from "../../backend/src/fleet";
import { digest } from "../../backend/src/pairing";
import { receiver, roadService } from "../../backend/src/road-service";
import { telemetryWriter } from "../../backend/src/telemetry";
import { conditions } from "../../backend/src/traffic";
import { telemetry } from "../../backend/src/validation";
import {
  type FeedSnapshot,
  FRESH_MS,
  feedCursor,
  feedHeaders,
  restoreFeed,
  type Snapshot,
} from "../../packages/transit/src";
import { check, isolated } from "../live-server";
import { bounded, budget, round, summary } from "./host";

// Replay the same captures without wall-clock sleeps or an HTTP client. The
// file and memory variants must agree before comparing their timings.
const network = validateCatalogue(pilot, true);
const epoch = Date.UTC(2026, 11, 22, 3, 15);
const now = () => performance.now();
const encoder = new TextEncoder();
const brotli = (bytes: Uint8Array) =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } });

// Compare identical mature frames independent of how many readers arrive
// before a background job finishes. The load trial counts actual savings.
async function popular(bytes: Uint8Array, initial: number) {
  const before = now();
  const pending = new Promise<Buffer>((resolve, reject) => {
    brotliCompress(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }, (err, result) => {
      if (err) reject(err);
      else resolve(result);
    });
  });
  const queued = now();
  const encoded = await pending;
  const end = now();
  check(brotliDecompressSync(encoded).equals(bytes), "Brotli round trip failed.");
  return {
    bytes: Math.min(initial, encoded.length),
    enqueueUs: (queued - before) * 1000,
    elapsedUs: (end - before) * 1000,
  };
}
const writes = () => Number(readFileSync("/proc/self/io", "utf8").match(/wchar:\s+(\d+)/)?.[1]);

async function ingest(path: string, size: number, pages?: number) {
  using db = openDatabase(path, true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, size, 100, false, false);
  store.provision(registered);
  const write = telemetryWriter(store);
  const batches: number[] = [];
  const snapshots: number[] = [];
  const speeds: number[] = [];
  const validate: number[] = [];
  const hash: number[] = [];
  for (const unit of senders) {
    check(unit.reading, "Missing road driver.");
    store.ingest(unit.reading(epoch), unit.token, epoch);
  }
  // Change the threshold on this throwaway connection only. Include a final
  // drain so a larger WAL cannot make outstanding writes disappear from totals.
  if (pages) db.exec(`PRAGMA wal_autocheckpoint=${pages}`);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const start = writes();
  const width = size / 50;
  for (let k = 0; k < 500; k++) {
    const t = epoch + 10_000 + k * 200;
    const group = [];
    for (let i = k % 50; i < size; i += 50) {
      const unit = senders[i];
      check(unit.reading, "Missing road driver.");
      const body = JSON.stringify(unit.reading(t));
      const before = now();
      const fix = telemetry.parse(JSON.parse(body));
      const checked = now();
      digest(unit.token);
      const hashed = now();
      validate.push((checked - before) * 1000);
      hash.push((hashed - checked) * 1000);
      group.push({ fix, token: unit.token });
    }
    const before = now();
    const results = await Promise.all(group.map(({ fix, token }) => write(fix, token, t)));
    batches.push((now() - before) * 1000);
    check(
      results.every((v) => v === "accepted"),
      "Report rejected.",
    );
    if (k % 5 === 4) {
      const begin = now();
      store.snapshot(t);
      const end = now();
      conditions(db, network.version, t);
      speeds.push((now() - end) * 1000);
      snapshots.push((end - begin) * 1000);
    }
  }
  const written = writes() - start;
  const walBytes = path === ":memory:" ? undefined : statSync(`${path}-wal`).size;
  const end = now();
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const drainMs = now() - end;
  const withDrain = writes() - start;
  const samples = db.query<{ n: number }, []>("SELECT SUM(samples) AS n FROM traffic").get()?.n;
  const snapshot = store.snapshot(epoch + 110_000);
  check(
    db.query<{ quick_check: string }, []>("PRAGMA quick_check").get()?.quick_check === "ok",
    "Corrupt replay.",
  );
  const checksum = Bun.hash(JSON.stringify(snapshot)).toString(16);
  console.log(
    JSON.stringify({
      size,
      storage: path === ":memory:" ? "memory" : "WAL",
      reports: width * batches.length,
      width,
      written,
      withDrain,
      walBytes,
      pages,
      over6ms: batches.filter((t) => t > 6000).length,
      samples,
      checksum,
      drainMs: round(drainMs),
      validateUs: summary(validate),
      digestUs: summary(hash),
      batchUs: summary(batches),
      snapshotUs: summary(snapshots),
      conditionsUs: summary(speeds),
    }),
  );
  return { snapshot, samples };
}

// Replay the practice worker's radio gaps, drift and retries through the
// authenticated HTTP handler. A rejection or retry must leave the last
// accepted capture intact, even when the vehicle is too old for prediction.
function receivers(
  app: ReturnType<typeof createApi>,
  units: ReturnType<typeof roadService>["senders"],
) {
  const last = new Map<string, number>();
  const counts = { skipped: 0, accepted: 0, duplicate: 0, accuracy: 0, jump: 0, stale: 0 };
  for (const [i, unit] of units.entries()) receiver(unit, i);
  async function send(i: number, at: number) {
    const unit = units[i];
    if (unit.skip?.(at)) {
      counts.skipped++;
      return;
    }
    const fix = unit.reading?.(at);
    check(fix, "Receiver did not capture a fix.");
    const res = await app.request("/api/telemetry", {
      method: "POST",
      headers: { Authorization: `Bearer ${unit.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(fix),
    });
    const { status, code } = await res.json();
    if (res.status === 422 && (code === "accuracy" || code === "jump")) {
      if (code === "accuracy") counts.accuracy++;
      else counts.jump++;
      return;
    }
    check(res.status === 202, "Unexpected receiver response.");
    const time = Date.parse(fix.recordedAt);
    const id = unit.vehicle.id;
    if (status === "duplicate") {
      check(last.get(id) === time, "Unexpected retry.");
      counts.duplicate++;
    } else {
      check(status === "accepted" && time > (last.get(id) ?? 0), "Invalid acknowledgement.");
      last.set(id, time);
      counts.accepted++;
    }
  }
  function verify({ vehicles, time }: FeedSnapshot) {
    check(vehicles.length === last.size, "Unexpected receiver expiry.");
    for (const v of vehicles) {
      check(v.recordedAt === last.get(v.id), "Receiver changed an unacknowledged fix.");
      if (time - v.recordedAt > FRESH_MS) counts.stale++;
    }
  }
  return { send, verify, counts };
}

async function frames(size: number, radio = false, fixture?: string) {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  let time = epoch;
  const app = createApi(store, await settings({}, true), () => time);
  const { registered, senders } = roadService(network, size, 100, false, false);
  store.provision(registered);
  const devices = radio ? receivers(app, senders) : undefined;
  const stats: Record<string, number[]> = {};
  let previous: FeedSnapshot | undefined;
  function sample(key: string, value: number) {
    stats[key] ??= [];
    stats[key].push(value);
  }
  // Half the fleet advances between reads. Let traffic accumulate for five
  // simulated minutes before comparing the next 60 frames at identical times.
  for (let k = 0; k <= 120; k++) {
    time += 5000;
    const pending: Promise<void>[] = [];
    for (const [i, u] of senders.entries()) {
      if (k && i % 2 !== k % 2) continue;
      const at = time - (Math.floor(i / 2) % 25) * 200;
      if (devices) {
        pending.push(devices.send(i, at));
        continue;
      }
      check(u.reading, "Missing road driver.");
      store.ingest(u.reading(at), u.token, at);
    }
    if (devices) await Promise.all(pending);
    const start = now();
    const response = await app.request("/api/live", {
      headers: feedHeaders(previous?.cursor),
    });
    const bytes = await response.bytes();
    const decoded = now();
    const data = JSON.parse(new TextDecoder().decode(bytes));
    const snapshot = restoreFeed(data, previous);
    const end = now();
    // Radio gaps in this replay never reach five-minute public expiry.
    // A silent fallback to full fleets would invalidate the size comparison.
    const incremental = "changes" in data;
    check(response.ok && incremental === !!previous, "Unexpected feed response.");
    const full = store.snapshot(time);
    devices?.verify(full);
    const complete = encoder.encode(JSON.stringify(full));
    const reference = JSON.parse(new TextDecoder().decode(complete));
    const cold = await app.request("/api/live", { headers: feedHeaders() });
    const packed = await cold.bytes();
    const initial = JSON.parse(new TextDecoder().decode(packed));
    check(cold.ok && "columns" in initial, "Expected a compact full fleet.");
    for (const restored of [snapshot, restoreFeed(initial)])
      check(isDeepStrictEqual(JSON.parse(JSON.stringify(restored)), reference), "Feed mismatch.");
    const cursor = feedCursor(response.headers);
    check(cursor, "Replay did not receive a supported cursor.");
    if (fixture && k === 61) {
      // Save a single verified delta for both loopback HTTP implementations.
      // Compress once outside the measured processes, independent of timing.
      const request = {
        ...feedHeaders(previous?.cursor),
        "Accept-Encoding": "gzip, deflate, br, zstd",
      };
      const headers = Object.fromEntries(response.headers);
      headers["content-encoding"] = "br";
      const body = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
      check(brotliDecompressSync(body).equals(bytes), "Fixed frame mismatch.");
      await Bun.write(fixture, JSON.stringify({ request, headers, body: body.toString("base64") }));
      console.log(JSON.stringify({ fixture, size, jsonBytes: bytes.length, brBytes: body.length }));
      return;
    }
    previous = { ...snapshot, cursor };
    if (k <= 60) continue;
    sample("buildUs", (decoded - start) * 1000);
    sample("restoreUs", (end - decoded) * 1000);
    sample("fullGzip", Bun.gzipSync(complete, { level: 4 }).length);
    sample("fullBrotli", brotli(complete).length);
    sample("compactGzip", Bun.gzipSync(packed, { level: 4 }).length);
    const compact = brotli(packed);
    sample("compactBrotli", compact.length);
    const before = now();
    const gzip = Bun.gzipSync(bytes, { level: 4 });
    const middle = now();
    const br = brotli(bytes);
    sample("brotliUs", (now() - middle) * 1000);
    sample("gzipUs", (middle - before) * 1000);
    sample("plain", bytes.length);
    sample("gzip", gzip.length);
    sample("brotli", br.length);
    const fullResult = await popular(packed, compact.length);
    const deltaResult = await popular(bytes, br.length);
    sample("popularCompact", fullResult.bytes);
    sample("popularCompactUs", fullResult.elapsedUs);
    sample("popularCompactEnqueueUs", fullResult.enqueueUs);
    sample("popularDelta", deltaResult.bytes);
    sample("popularDeltaUs", deltaResult.elapsedUs);
    sample("popularDeltaEnqueueUs", deltaResult.enqueueUs);
  }
  console.log(
    JSON.stringify({
      size,
      receivers: devices?.counts,
      frames: Object.fromEntries(
        Object.entries(stats).map(([k, v]) => [
          k,
          {
            mean: round(v.reduce((a, b) => a + b, 0) / v.length),
            ...summary(v),
          },
        ]),
      ),
    }),
  );
}

// The public frame can change once a second across staggered riders.
// Alternate query order and check every field before reporting timings.
async function refresh(size: number) {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const { registered, senders } = roadService(network, size, 100, false, false);
  store.provision(registered);
  const write = telemetryWriter(store);
  const full: number[] = [];
  const live: number[] = [];
  let prior: Snapshot | undefined;
  const rounds = size <= 2000 ? 45 : 20;
  for (let step = 0; step <= rounds; step++) {
    const time = epoch + step * 1000;
    const batch = [];
    for (let i = step % 10; i < size; i += step ? 10 : 1) {
      const unit = senders[i];
      check(unit.reading, "Missing road driver.");
      batch.push(write(unit.reading(time), unit.token, time));
    }
    check(
      (await Promise.all(batch)).every((s) => s === "accepted"),
      "Unexpected GPS result.",
    );
    const measure = (samples: number[], build: () => Snapshot) => {
      const start = now();
      const frame = build();
      if (step > 4) samples.push(now() - start);
      return frame;
    };
    const reference = () => measure(full, () => store.snapshot(time));
    const update = () => measure(live, () => store.liveSnapshot(time, prior));
    const [a, b] = step % 2 ? [reference(), update()] : [update(), reference()];
    check(isDeepStrictEqual(a, b), "Inconsistent public frame.");
    prior = step % 2 ? b : a;
  }
  console.log(
    JSON.stringify({ size, compared: rounds + 1, fullMs: summary(full), liveMs: summary(live) }),
  );
}

if (!process.env.AAYO_CAPACITY) {
  const option = Bun.argv.slice(2);
  if (
    option.length > 1 ||
    (option.length && !["--checkpoints", "--receivers", "--refresh", "--frame"].includes(option[0]))
  ) {
    console.error("Usage: bun run capacity:replay [--checkpoints|--receivers|--refresh|--frame]");
    process.exit(1);
  }
  await bounded(import.meta.path, option[0]?.slice(2) ?? "replay");
}
await isolated("capacity", async (dir) => {
  budget();
  if (process.env.AAYO_CAPACITY === "frame") {
    await frames(300, false, join(dir, "..", "frame.json"));
    return;
  }
  if (process.env.AAYO_CAPACITY === "refresh") {
    for (const size of [300, 2000, 10000, 40000, 50000]) await refresh(size);
    return;
  }
  if (process.env.AAYO_CAPACITY === "checkpoints") {
    let reference: Awaited<ReturnType<typeof ingest>> | undefined;
    for (const [i, pages] of [4000, 1000, 16000, 16000, 1000, 4000].entries()) {
      const result = await ingest(join(dir, `${i}.sqlite`), 2000, pages);
      reference ??= result;
      check(isDeepStrictEqual(reference, result), "Checkpoint variants disagree.");
    }
    return;
  }
  for (const size of [300, 2000]) {
    if (process.env.AAYO_CAPACITY === "receivers") {
      await frames(size, true);
      continue;
    }
    const memory = await ingest(":memory:", size);
    const disk = await ingest(join(dir, `${size}.sqlite`), size);
    check(isDeepStrictEqual(memory, disk), "Storage variants disagree.");
    await frames(size);
  }
});
