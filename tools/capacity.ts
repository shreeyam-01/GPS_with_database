import { Database } from "bun:sqlite";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { roadService } from "../backend/src/road-service";
import {
  type FeedSnapshot,
  type Fleet,
  feedCursor,
  feedHeaders,
  indexNetwork,
  type Network,
  restoreFeed,
} from "../packages/transit/src";
import { bounded, budget, httpConcurrency, round, summary } from "./capacity-host";
import { type Link, withLink } from "./capacity-link";
import { type Endpoint, gpsPorts, withProxy } from "./capacity-tls";
import { check, isolated, live, type RequestApi, signIn } from "./live-server";

const input = process.env.AAYO_CAPACITY ?? (Bun.argv.slice(2).join(":") || "10:100");
const [people, devices, profile = "steady", rate] = input.split(":");
const riders = Number(people);
const gps = Number(devices);
const offload = profile === "https-offload";
const edit = profile === "https-recovery" || offload;
const mbps = rate === undefined ? undefined : Number(rate);
const mixed = edit || profile === "mixed" || profile === "https-mixed";
const cadence = profile === "phones" ? 5000 : 10000;
const https = profile.startsWith("https");
const resident = profile.startsWith("https-resident");
const grpc = profile.startsWith("https-grpc");
const mutual = grpc || profile.startsWith("https-mtls");
const spread = profile.startsWith("spread");
const encoding = profile === "browser" || https ? "gzip, deflate, br, zstd" : "gzip";
// Limit bursts to 200 simultaneous reports. Only individually staggered
// devices can go higher, still subject to the same riders × devices bound.
const gpsLimit = spread ? 50_000 : edit ? 2000 : profile === "phones" ? 5000 : 10_000;
const riderLimit = edit ? 20_000 : mixed ? 10_000 : 250_000;
const profiles = [
  "steady",
  "full",
  "mixed",
  "phones",
  "minute",
  "spread",
  "spread-resident",
  "browser",
  "https",
  "https-mixed",
  "https-minute",
  "https-mtls",
  "https-mtls-minute",
  "https-grpc",
  "https-grpc-minute",
  "https-grpc-preconnect",
  "https-grpc-preconnect-minute",
  "https-preconnect",
  "https-recovery",
  "https-offload",
  "https-resident",
  "https-resident-minute",
];
if (
  (input !== `${riders}:${gps}` &&
    input !== `${riders}:${gps}:${profile}${mbps === undefined ? "" : `:${mbps}`}`) ||
  (mbps !== undefined && (!edit || (mbps !== 500 && mbps !== 1000))) ||
  !profiles.includes(profile) ||
  !Number.isInteger(riders) ||
  riders < 1 ||
  riders > riderLimit ||
  !Number.isInteger(gps) ||
  gps < (edit || mutual ? 1 : 0) ||
  gps > gpsLimit ||
  riders * gps > 90_000_000
) {
  console.error(
    `Usage: bun run capacity RIDERS GPS [${profiles.join("|")}] (1–${riderLimit} riders, ${edit || mutual ? 1 : 0}–${gpsLimit} GPS, product ≤ 90000000). Only https-recovery and https-offload accept a final link rate of 500 or 1000 Mbit/s.`,
  );
  process.exit(1);
}
if (!process.env.AAYO_CAPACITY) await bounded(import.meta.path, input);

const now = () => performance.now();
const period = 5000;
const duration = profile.endsWith("minute") ? 60_000 : 4 * period;
const pendingLimit = 512;
// A fresh server normally pays for one full response per rider in five
// seconds. Isolate the ongoing cost by seeding adjacent riders with an
// identical initial frame in the resident profiles only. Every measured
// slot still fetches independently and carries its own previous cursor.
const warmupRiders = resident ? Math.min(1000, riders) : riders;

async function register(request: RequestApi, network: Network) {
  const { headers } = await signIn(request);
  const index = indexNetwork({ ...network, demo: true });
  const { registered } = roadService(index, Math.max(530, gps), 0);
  const { senders } = roadService(index, gps, 100, false, false);
  for (const [i, unit] of registered.entries()) {
    const vehicle = { ...unit.vehicle, id: `load-${i}` };
    await (await request("/api/admin/vehicles", 201, vehicle, headers)).arrayBuffer();
    const sender = senders[i];
    if (!sender) continue;
    sender.deviceId = `gps-${i}`;
    const device = { id: sender.deviceId, vehicleId: vehicle.id };
    const result = await request("/api/admin/devices", 201, device, headers);
    sender.token = ((await result.json()) as { token: string }).token;
  }
  return { senders, headers };
}

// An authenticated rename preserves the assignment and forces every rider
// to replace its ordered fleet. Prepare the revision outside the timed run.
const newName = "Edited vehicle";
async function prepareEdit(request: RequestApi, headers: { Cookie: string }) {
  const fleet: Fleet = await (await request("/api/admin/fleet", 200, undefined, headers)).json();
  const vehicle = fleet.vehicles.find((v) => v.id === "load-0");
  check(vehicle && vehicle.name !== newName, "Missing vehicle for the edit.");
  return async () => {
    const start = now();
    const res = await request(
      "/api/admin/vehicles/load-0",
      200,
      { name: newName, routeId: vehicle.routeId },
      { ...headers, "If-Match": `"${vehicle.revision}"` },
      "PUT",
    );
    check((await res.json()).ok, "Fleet edit failed.");
    return round(now() - start);
  };
}

// Cold guest arrivals: HTML, entry scripts and styles, fonts, API bootstrap,
// overview and one busy local street tile. The live GET is measured separately.
function landingPage() {
  const assets = "frontend/dist/assets";
  const files = readdirSync(assets);
  const local = files.filter((name) => /^local-.*\.json$/.test(name));
  const size = (name: string) => statSync(join(assets, name)).size;
  const tile = local.sort((a, b) => size(b) - size(a))[0];
  const entry = files.filter((name) => /^(app-|queries-|valley-)|\.woff2$/.test(name));
  check(tile && entry.length >= 6, "Expected a compiled rider page.");
  return [
    "/",
    "/api/network",
    "/api/session",
    "/aayo.svg",
    ...[...entry, tile].map((name) => `/assets/${name}`),
  ];
}

// Audit outside the timed window. The last fix may have arrived after the
// last rider read, so require every device's final committed capture as well.
function audit(dir: string, accepted: Map<string, number>) {
  const file = join(dir, "live.sqlite");
  using db = new Database(file, { readonly: true });
  const fixes = db
    .query<{ device_id: string; recorded_at: number }, []>(
      "SELECT device_id, recorded_at FROM fixes",
    )
    .all();
  return {
    fixes: fixes.length,
    matched: fixes.filter((f) => accepted.get(f.device_id) === f.recorded_at).length,
    quickCheck: db.query<{ quick_check: string }, []>("PRAGMA quick_check").get()?.quick_check,
    pageSize: db.query<{ page_size: number }, []>("PRAGMA page_size").get()?.page_size,
    dbBytes: statSync(file).size,
    walBytes: statSync(`${file}-wal`).size,
  };
}

async function measure(
  dir: string,
  usage: ReturnType<typeof budget>,
  request: RequestApi,
  network: Network,
  { origin, ca, proxyPid, hardware }: Endpoint,
  pid: number,
  link?: Link,
) {
  const { senders, headers } = await register(request, network);
  check(!!hardware === mutual && !!network.pairingOnly === mutual, "Wrong GPS policy.");
  using gateway =
    grpc && hardware
      ? (await import("../backend/src/gps-client")).gateway(
          new URL(hardware.origin),
          hardware.tls,
          senders,
        )
      : undefined;
  const rename = edit && (await prepareEdit(request, headers));
  const poll: number[] = [];
  const warmup: number[] = [];
  const first: number[] = [];
  const shared: number[] = [];
  const uploads: number[] = [];
  const lag: number[] = [];
  const initial = new Map<string, number>();
  const advanced = new Set<string>();
  const accepted = new Map<string, number>();
  const common = {
    proxy: false,
    verbose: false,
    redirect: "error",
    tls: ca ? { ca } : undefined,
  } as const;
  let oldest = 0;
  let bytes = 0;
  let warmupBytes = 0;
  let posted = 0;
  let missed = 0;
  let failed = 0;
  let late = 0;
  let maxPending = 0;
  const clients: (FeedSnapshot | undefined)[] = [];
  const checked = new Map<string, { base?: string; value: FeedSnapshot; earliest: number }>();
  let deltas = 0;
  const paths = mixed ? landingPage() : [];
  let extraBytes = 0;
  let extraReads = 0;
  let immutableBytes = 0;
  let guestIndex = 0;
  let offloadedReads = 0;
  const starts: number[] = [];
  const replacements: number[] = [];
  let recoveryBytes = 0;
  let recoveryGuests = 0;
  async function arrival(replacing: boolean) {
    const start = now();
    const signal = AbortSignal.timeout(4000);
    // Measure the origin side of a warm static cache. The first guest of
    // every ten fetches every file and checks the assumed cache policy.
    const hit = offload && guestIndex++ % 10 !== 0;
    for (const path of paths) {
      const asset = path.startsWith("/assets/");
      if (hit && asset) {
        offloadedReads++;
        continue;
      }
      const res = await fetch(origin + path, {
        ...common,
        decompress: false,
        headers: { "Accept-Encoding": encoding },
        signal,
      });
      const data = await res.bytes();
      check(res.ok && data.length > 0, "Guest page failed.");
      extraReads++;
      extraBytes += data.length;
      if (replacing) recoveryBytes += data.length;
      // Estimate the portion a static asset cache could keep off the origin.
      // Never count the session, live fleet, HTML or changing catalogue here.
      const cache = res.headers.get("cache-control");
      if (offload && asset)
        check(cache?.includes("public") && cache.includes("immutable"), "Unexpected cache policy.");
      if (cache?.includes("immutable")) immutableBytes += data.length;
    }
    if (replacing) recoveryGuests++;
    starts.push(now() - start);
  }
  async function report(i: number, measured: boolean) {
    const start = now();
    const unit = senders[i];
    const fix = unit.reading?.(Date.now());
    check(fix, "Missing simulated reading.");
    if (gateway) {
      check((await gateway.report(unit, fix)) === "ACCEPTED", "gRPC write failed.");
    } else {
      const body = JSON.stringify(fix);
      const res = await fetch(`${hardware?.origin ?? origin}/api/telemetry`, {
        ...common,
        tls: hardware?.tls ?? common.tls,
        method: "POST",
        body,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${unit.token}` },
        signal: AbortSignal.timeout(4000),
      });
      check(res.status === 202 && (await res.json()).status === "accepted", "GPS write failed.");
      if (measured) posted += body.length;
    }
    if (measured) {
      uploads.push(now() - start);
      accepted.set(unit.deviceId, Date.parse(fix.recordedAt));
    }
  }
  // Validate each distinct shared snapshot. Re-parsing a fleet for every virtual
  // rider would benchmark the generator's JSON parser instead of the service.
  async function refresh(i: number, measured: boolean, replacing = false) {
    const previous = clients[i];
    const headers: Record<string, string> = {
      "Accept-Encoding": encoding,
      ...(profile !== "full" && feedHeaders(previous?.cursor)),
    };
    const start = now();
    const res = await fetch(`${origin}/api/live`, {
      ...common,
      decompress: false,
      headers,
      signal: AbortSignal.timeout(4000),
    });
    const body = await res.bytes();
    const tag = res.headers.get("etag");
    check(res.ok && tag && body.length === Number(res.headers.get("content-length")), "Bad body.");
    const latency = now() - start;
    const known = checked.get(tag);
    if (replacing) {
      replacements.push(latency);
      recoveryBytes += body.length;
    }
    if (measured) {
      poll.push(latency);
      (known ? shared : first).push(latency);
      bytes += body.length;
    } else {
      warmup.push(latency);
      warmupBytes += body.length;
    }
    if (known) {
      oldest = Math.max(oldest, Date.now() - known.earliest);
      if (known.base) {
        check(known.base === headers["Aayo-Base"], "Mismatched GPS update.");
        if (measured) deltas++;
      }
      clients[i] = known.value;
      return;
    }
    const coding = res.headers.get("content-encoding");
    const data =
      coding === "br" ? brotliDecompressSync(body) : coding ? Bun.gunzipSync(body) : body;
    const payload = JSON.parse(new TextDecoder().decode(data));
    if (measured && "changes" in payload) deltas++;
    const snapshot: FeedSnapshot = restoreFeed(payload, previous);
    if (replacing)
      check(
        payload.columns && snapshot.vehicles.some((v) => v.id === "load-0" && v.name === newName),
        "Expected a compact fleet with the updated name.",
      );
    snapshot.cursor = feedCursor(res.headers);
    check(
      snapshot.networkVersion === network.version && snapshot.vehicles.length === gps,
      "Bad fleet.",
    );
    let earliest = Infinity;
    for (const v of snapshot.vehicles) {
      check(!v.simulated && !v.departAt && !v.offRoute, "Unexpected GPS fix.");
      earliest = Math.min(earliest, v.recordedAt);
      if (!measured) initial.set(v.id, v.recordedAt);
      else if (v.recordedAt > (initial.get(v.id) ?? Infinity)) advanced.add(v.id);
    }
    oldest = Math.max(oldest, Date.now() - earliest);
    clients[i] = snapshot;
    checked.set(tag, { base: payload.base, value: snapshot, earliest });
    if (checked.size > 32) checked.delete(checked.keys().next().value ?? "");
  }

  for (let i = 0; i < gps; i += 24)
    await Promise.all(senders.slice(i, i + 24).map((_, j) => report(i + j, false)));
  await Bun.sleep(350);
  // A very large full response can block the first wave of GPS writes.
  // Isolate that cost by starting with one complete fleet and letting its
  // one-second shared response expire. The normal warmup still runs below.
  let initialReadMs: number | undefined;
  if (profile === "spread-resident") {
    await refresh(0, false);
    initialReadMs = warmup.pop();
    warmupBytes = 0;
    for (let i = 1; i < riders; i++) clients[i] = clients[0];
    await Bun.sleep(1010);
  }
  // Absolute deadlines. Drop overdue or excess work and fail the trial rather
  // than building an unbounded queue or hiding overload in the measured rate.
  async function phase(ms: number, measured: boolean) {
    const pending = new Set<Promise<void>>();
    const start = now();
    function issue(due: number, run: () => Promise<void>) {
      const delay = now() - due;
      if (pending.size >= pendingLimit || delay > 100) {
        if (delay > 100) late++;
        missed++;
        return;
      }
      if (measured) lag.push(delay);
      const task = run()
        .catch(() => {
          failed++;
        })
        .finally(() => pending.delete(task));
      pending.add(task);
      maxPending = Math.max(maxPending, pending.size);
    }
    // Maintain the phase of each sender across the warmup boundary, even
    // when an odd number of devices report at evenly spaced intervals.
    const groups = spread || mutual ? Math.max(1, gps) : cadence / 200;
    const offset = measured ? period : 0;
    let group = Math.ceil((offset * groups) / cadence);
    const endGroup = Math.ceil(((ms + offset) * groups) / cadence);
    const population = measured ? riders : warmupRiders;
    const reads = (population * ms) / period;
    let r = 0;
    while (r < reads || group < endGroup) {
      const readAt = r < reads ? start + (r * period) / population : Infinity;
      const sendAt = group < endGroup ? start + ((group * cadence) / groups - offset) : Infinity;
      const due = Math.min(readAt, sendAt);
      const wait = due - now();
      if (wait > 0) {
        await Bun.sleep(Math.ceil(wait));
        continue;
      }
      if (sendAt <= readAt) {
        const bucket = group++ % groups;
        for (let i = bucket; i < gps; i += groups) issue(due, () => report(i, measured));
      } else {
        // Rotate arrivals between clients, keeping the total rider count fixed.
        const cold = measured && mixed && (r + Math.floor(r / riders)) % 50 === 0;
        const replacing = measured && edit && r < riders;
        const rider = r++ % riders;
        if (cold) {
          clients[rider] = undefined;
          issue(due, () => arrival(replacing));
        }
        issue(due, () => refresh(rider, measured, replacing));
      }
      if (missed + failed > 20) break;
    }
    await Promise.all(pending);
    if (failed + missed <= 20) await Bun.sleep(Math.max(0, start + ms - now()));
  }
  // Exercise the client's TLS pool without ever requesting a live frame.
  // Every rider still needs its own full GET during the initial wave.
  let preconnectMs: number | undefined;
  if (profile.includes("-preconnect")) {
    const start = now();
    await Promise.all(
      Array.from({ length: httpConcurrency }, async () => {
        const res = await fetch(`${origin}/healthz`, {
          ...common,
          signal: AbortSignal.timeout(4000),
        });
        check(res.ok && (await res.json()).mode === "live", "Proxy not ready.");
      }),
    );
    preconnectMs = round(now() - start);
  }
  const coldStart = usage(pid, proxyPid);
  await phase(period, false);
  check(
    !failed && !missed,
    `Warmup: ${failed} failed, ${missed} missed, ${late} late, ${maxPending} pending at peak. ${warmup.length} reads completed in ${round(now() - coldStart.at)} ms.`,
  );
  const warmupPending = maxPending;
  // Fill backwards so a source slot cannot be overwritten before it is read.
  if (warmupRiders < riders) {
    for (let i = riders - 1; i >= 0; i--)
      clients[i] = clients[Math.floor((i * warmupRiders) / riders)];
  }
  maxPending = 0;
  const warmed = usage(pid, proxyPid);
  const editMs = rename ? await rename() : undefined;
  if (rename) checked.clear();
  const before = rename ? usage(pid, proxyPid) : warmed;
  const priorBytes = link?.bytes ?? 0;
  if (link) link.firstUntil = before.at + period;
  await phase(duration, true);
  const after = usage(pid, proxyPid);
  const elapsed = after.at - before.at;
  const database = audit(dir, accepted);
  const result = {
    riders,
    gps,
    registered: Math.max(530, gps),
    profile,
    cadence,
    deltas,
    elapsedMs: round(elapsed),
    failed,
    missed,
    late,
    preconnectMs,
    warmupPending,
    maxPending,
    // Count the initial wave separately: it can saturate a CPU quota even
    // when every later read is a small incremental response.
    warmupGroupPct: round((warmed.groupUs - coldStart.groupUs) / (10 * (warmed.at - coldStart.at))),
    warmupThrottles: warmed.throttles - coldStart.throttles,
    advanced: advanced.size,
    oldest,
    initialReadMs: initialReadMs === undefined ? undefined : round(initialReadMs),
    bytesPerWarmupRead: round(warmupBytes / warmup.length),
    warmupMs: summary(warmup),
    firstSeenMs: summary(first),
    sharedMs: summary(shared),
    pollMs: summary(poll),
    uploadMs: summary(uploads),
    dispatchLagMs: summary(lag),
    bytesPerPoll: round(bytes / poll.length),
    bytesPerUpload: !grpc && uploads.length ? round(posted / uploads.length) : null,
    arrivals: mixed
      ? {
          extraReads,
          extraBytes,
          immutableBytes,
          offloadedReads: offload ? offloadedReads : undefined,
          assetsMs: summary(starts),
        }
      : undefined,
    // Count all bytes for slots offered in the first five seconds, even if
    // the client's final page request finishes just after the next cycle.
    recovery: edit
      ? { editMs, guests: recoveryGuests, bytes: recoveryBytes, pollMs: summary(replacements) }
      : undefined,
    bodyMbps: round(((bytes + extraBytes) * 0.008) / elapsed),
    link: link
      ? {
          mbps: link.mbps,
          connections: link.connections,
          bytes: link.bytes,
          maxWaitMs: round(link.maxWaitMs),
          firstBytes: link.firstBytes,
          // An overloaded run can abort before the first five seconds elapse.
          firstMbps: elapsed >= period ? round(((link.firstBytes * 0.008) / period) * 1.06) : null,
          timedBytes: link.bytes - priorBytes,
          timedMbps: round(((link.bytes - priorBytes) * 0.008 * 1.06) / elapsed),
        }
      : undefined,
    cpuPct: round(((after.cpu - before.cpu) * 100000) / elapsed),
    driverPct: round(((after.driver - before.driver) * 100000) / elapsed),
    proxyPct: proxyPid ? round(((after.proxy - before.proxy) * 100000) / elapsed) : undefined,
    groupPct: round((after.groupUs - before.groupUs) / (10 * elapsed)),
    throttles: after.throttles - before.throttles,
    rssKiB: after.rssKiB,
    driverRssKiB: after.driverRssKiB,
    proxyRssKiB: after.proxyRssKiB,
    peakMiB: round(after.peakMiB),
    database: {
      ...database,
      writeChars: after.written - before.written,
      writeBytes: after.writeBytes - before.writeBytes,
    },
  };
  console.log(JSON.stringify(result));
  check(
    !failed &&
      !missed &&
      poll.length === (duration / period) * riders &&
      extraReads + offloadedReads === starts.length * paths.length &&
      (!edit ||
        (replacements.length === riders &&
          deltas === poll.length - riders - (starts.length - recoveryGuests))) &&
      uploads.length === (duration / cadence) * gps &&
      advanced.size === gps &&
      oldest < 18000 &&
      database.fixes === gps &&
      database.matched === gps &&
      database.quickCheck === "ok",
    "Trial failed.",
  );
}

await isolated("capacity", async (dir) => {
  const usage = budget();
  const ports = mutual ? await gpsPorts() : undefined;
  await live(
    dir,
    (request, network, origin, pid) => {
      const run = (endpoint: Endpoint, link?: Link) =>
        measure(dir, usage, request, network, endpoint, pid, link);
      if (!https) return run({ origin });
      return withProxy(
        dir,
        origin,
        (endpoint) => (mbps ? withLink(endpoint, mbps, run) : run(endpoint)),
        ports,
      );
    },
    ports,
  );
});
