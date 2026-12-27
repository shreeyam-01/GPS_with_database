"""Run one local capacity series in order, stopping at the first failed guard."""

import argparse
import csv
from datetime import date
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[2]
STREAM = "https-grpc-preconnect"


def series(name):
    if name == "single":
        for n in (10, 100, 1000):
            yield n, n, STREAM, "--nginx-only"
        yield 1000, 300, "https-mtls", "--nginx-only"
        yield 20000, 2000, STREAM, "--nginx-only"
        for n in (60000, 120000, 160000):
            yield n, 300, STREAM, "--nginx-only"
    elif name == "shared":
        for n in (10, 100, 1000, 60000, 120000, 160000, 170000):
            yield n, 300, STREAM + "-shared", "--nginx-only"
    elif name == "fleet":
        for gps in (10, 100, 1000, 2000, 5000, 10000):
            yield 1000, gps, STREAM, "--nginx-only"
    elif name == "dense":
        for riders in (1000, 20000, 30000, 40000):
            yield riders, 2000, STREAM, "--nginx-only"
    elif name == "sustained":
        # After the smaller steps, require a short pass before both full minutes.
        for riders, gps, profile in ((170000, 300, STREAM + "-shared"), (40000, 2000, STREAM)):
            yield riders, gps, profile, "--nginx-only"
            for _ in range(2):
                yield riders, gps, profile + "-minute", "--nginx-only"
    elif name == "together":
        for n in (10, 100, 1000):
            yield n, n, STREAM, "--nginx"
    elif name == "tls":
        for riders in (10, 100, 1000, 60000, 120000):
            for flags in ((), ("--nginx",), ("--direct",)):
                yield riders, 300, STREAM, *flags
    elif name in ("riders", "direct"):
        proxy = "--nginx" if name == "riders" else "--direct"
        for riders in (10, 100, 1000, 10000, 60000, 120000, 140000, 160000, 180000, 200000):
            yield riders, 300, STREAM, proxy
    elif name == "streams":
        for gps in (10, 100, 300, 1000, 2000, 5000, 10000):
            yield 1000, gps, STREAM, "--nginx"
    elif name == "minute":
        for riders, gps in ((120000, 300), (20000, 2000)):
            for proxy in ("--nginx", "--direct"):
                yield riders, gps, STREAM + "-minute", proxy
    elif name == "gps":
        for gps in (10, 100, 300, 1000, 2000, 10000, 40000, 50000):
            yield 1000, gps, "spread"
    elif name == "edits":
        for riders, gps, link in [(1000, 300, 500), (10000, 300, 500), (3000, 2000, 500),
                                  (20000, 300, 1000), (6000, 2000, 1000)]:
            for profile in ("https-recovery", "https-rename"):
                yield riders, gps, profile, link, "--nginx"
        for riders, gps in [(18000, 300), (4000, 2000)]:
            for profile in ("https-offload", "https-rename-offload"):
                yield riders, gps, profile, 500, "--nginx"
    elif name == "cache":
        for profile in ("https-recovery", "https-rename", "https-offload", "https-rename-offload"):
            yield 15000, 300, profile, 500, "--nginx"
    elif name == "edge":
        # Run the likely overload last so a guard never skips the smaller controls.
        for riders in (1000, 15000, 20000):
            if riders < 20000:
                yield riders, 300, "https-edge-bypass", 500, "--nginx"
            for profile in ("https-edge", "https-rename-edge"):
                yield riders, 300, profile, 500, "--nginx"
        yield 20000, 300, "https-edge-bypass", 500, "--nginx"
    elif name == "lock":
        # Repeat in reverse order, always starting with an empty cache.
        for profile in ("https-edge", "https-edge-25ms", "https-edge-25ms", "https-edge"):
            yield 20000, 300, profile, 500, "--nginx"


def check(data, trial, pool=None):
    """Also reject valid HTTP results that exceeded the experiment's budget."""
    readers, gps, profile, *options = trial
    proxy = (options[-1][2:] if options else "caddy") if profile.startswith("https") else None
    mbps = options[0] if options and isinstance(options[0], int) else None
    if (data["riders"], data["gps"], data["profile"], data.get("riderProxy"),
            data.get("link", {}).get("mbps")) != (readers, gps, profile, proxy, mbps):
        raise ValueError("Result does not match the requested workload.")
    connections = data.get("newConnections")
    if (data["httpLimit"] != int(pool or 96)
            or (pool is None and connections is not None)
            or (pool is not None and (pool not in ("64", "96") or proxy not in ("nginx", "nginx-only")
                                      or type(connections) is not int or connections < 1))):
        raise ValueError("Unexpected client pool or missing nginx connection count.")
    seconds = 60 if profile.endswith("-minute") else 20
    reads = readers * seconds // 5
    if (data["missed"] or data["failed"] or data["late"] or data["cadence"] != 10000
            or data["registered"] != max(530, gps) or data["elapsedMs"] < 1000 * seconds - 1
            or data["dispatchLagMs"]["count"] != reads + gps * seconds // 10 + (reads // 50 if mbps else 0)
            or data["throttles"] or data["warmupThrottles"]
            or max(data["groupPct"], data["warmupGroupPct"]) > 325
            or data["peakMiB"] > 3000 or data["oldest"] >= 18000
            or data["dispatchLagMs"]["p95"] > 15 or data["dispatchLagMs"]["max"] > 100
            or data["pollMs"]["p95"] > 60 or data["uploadMs"]["p95"] > 100
            or max(data["warmupPending"], data["maxPending"]) > 512
            or data["warmupMs"]["count"] != readers
            or data["pollMs"]["count"] != reads
            or data["firstSeenMs"]["count"] + data["sharedMs"]["count"] != reads
            or data["uploadMs"]["count"] != gps * seconds // 10
            or data["database"]["quickCheck"] != "ok"
            or not data["advanced"] == gps == data["database"]["matched"] == data["database"]["fixes"]):
        raise ValueError("Failed timing, resource or delivery checks.")
    if mbps:
        # All edit series use multiples of 50, with one cold guest in every 50.
        link = data["link"]
        arrivals = data["arrivals"]
        guests = reads // 50
        # The guest sample contains four ordinary reads and seven immutable files.
        skipped = (guests - (guests + 9) // 10) * 7 if profile.endswith("offload") else 0
        patches = readers * 49 // 50 if "rename" in profile else 0
        if (not 0 < link["firstMbps"] <= 1.01 * mbps
                or not 0 < link["timedMbps"] <= 1.01 * mbps
                or not 0 < arrivals["immutableBytes"] < arrivals["extraBytes"]
                or arrivals["assetsMs"]["count"] != guests
                or arrivals["extraReads"] != 11 * guests - skipped
                or arrivals.get("offloadedReads", 0) != skipped
                or data["recovery"]["pollMs"]["count"] != readers
                or data["recovery"]["guests"] != readers // 50
                or data["recovery"]["namePatches"] != patches
                or data["deltas"] != (reads - readers) * 49 // 50 + patches):
            raise ValueError("Unexpected link rate, guest count or edit response.")
        if "edge" in profile:
            cache = arrivals["cache"]
            bypass = profile.endswith("-bypass")
            if (cache["misses"] != (0 if bypass else 7)
                    or cache["hits"] != (0 if bypass else (guests - 1) * 7)
                    or cache["bypasses"] != (7 * guests if bypass else 0)
                    or cache["hitBytes"] * guests != (0 if bypass else arrivals["immutableBytes"] * (guests - 1))):
                raise ValueError("Unexpected asset cache fills or hit bytes.")
    elif data["deltas"] != reads:
        raise ValueError("Expected an incremental response for every returning rider.")


def summary(data):
    link = data.get("link", {})
    edit = data.get("recovery", {})
    arrivals = data.get("arrivals", {})
    cache = arrivals.get("cache", {})
    return {
        "riders": data["riders"], "gps": data["gps"], "profile": data["profile"],
        "proxy": data.get("riderProxy", "none"), "elapsed_ms": data["elapsedMs"],
        "http_limit": data["httpLimit"], "new_connections": data.get("newConnections"),
        "initial_reads": data["warmupMs"]["count"], "initial_p95_ms": data["warmupMs"]["p95"],
        "reads": data["pollMs"]["count"], "reports": data["uploadMs"]["count"],
        "missed": data["missed"], "failed": data["failed"], "late": data["late"],
        "get_p50_ms": data["pollMs"]["p50"], "get_p95_ms": data["pollMs"]["p95"],
        "get_p99_ms": data["pollMs"]["p99"], "get_max_ms": data["pollMs"]["max"],
        "gps_p50_ms": data["uploadMs"]["p50"], "gps_p95_ms": data["uploadMs"]["p95"],
        "gps_p99_ms": data["uploadMs"]["p99"], "gps_max_ms": data["uploadMs"]["max"],
        "dispatch_p95_ms": data["dispatchLagMs"]["p95"], "dispatch_max_ms": data["dispatchLagMs"]["max"],
        "bun_pct": data["cpuPct"], "proxy_pct": data.get("proxyPct", 0),
        "generator_pct": data["driverPct"], "total_pct": data["groupPct"],
        "warmup_pct": data["warmupGroupPct"], "peak_MiB": data["peakMiB"],
        "proxy_RSS_KiB": data.get("proxyRssKiB"), "oldest_ms": data["oldest"],
        "warmup_pending": data["warmupPending"], "pending": data["maxPending"],
        "throttles": data["throttles"] + data["warmupThrottles"],
        "initial_bytes": data["bytesPerWarmupRead"], "poll_bytes": data["bytesPerPoll"],
        "body_Mbps": data["bodyMbps"], "br_saved_bytes": data["brotli"]["saved"],
        "br_smaller": data["brotli"]["reads"], "matched": data["database"]["matched"],
        "deltas": data["deltas"], "guest_requests": arrivals.get("extraReads"),
        "guests": arrivals.get("assetsMs", {}).get("count"),
        "guest_p95_ms": arrivals.get("assetsMs", {}).get("p95"),
        "guest_max_ms": arrivals.get("assetsMs", {}).get("max"),
        "immutable_bytes": arrivals.get("immutableBytes"), "hit_bytes": cache.get("hitBytes"),
        "cache_hits": cache.get("hits"), "cache_misses": cache.get("misses"), "bypasses": cache.get("bypasses"),
        "max_hit_ms": cache.get("maxHitMs"), "max_miss_ms": cache.get("maxMissMs"),
        "link_Mbps": link.get("mbps"), "first_Mbps": link.get("firstMbps"),
        "timed_Mbps": link.get("timedMbps"), "name_patches": edit.get("namePatches"),
        "first_get_p95_ms": edit.get("pollMs", {}).get("p95"),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("series", choices=("single", "shared", "fleet", "dense", "sustained",
                                           "together", "tls", "riders", "direct", "streams", "gps",
                                           "edits", "cache", "edge", "lock", "minute"))
    parser.add_argument("--list", action="store_true", help="print commands without running them")
    parser.add_argument("--steps", type=int, help="stop after this many trials")
    args = parser.parse_args()
    if args.steps is not None and args.steps < 1:
        parser.error("--steps must be positive")
    pool = os.environ.get("AAYO_NGINX_POOL")
    if args.series == "sustained" and not args.list and pool != "64":
        parser.error("The sustained comparison requires AAYO_NGINX_POOL=64.")
    if not args.list:
        parent = ROOT / ".artifacts" / "benchmarks" / date.today().isoformat()
        parent.mkdir(parents=True, exist_ok=True)
        out = Path(tempfile.mkdtemp(prefix=args.series + "-", dir=parent))
        print(f"Results: {out}", flush=True)
    for i, trial in enumerate(series(args.series), 1):
        if args.steps is not None and i > args.steps:
            break
        command = ["bun", "run", "capacity", *map(str, trial)]
        print(" ".join(command), flush=True)
        if args.list:
            continue
        # The capacity launcher owns the cgroup and ephemeral loopback ports.
        # A warmup failure may emit only stderr. Preserve it and stop.
        result = subprocess.run(command, cwd=ROOT, text=True, capture_output=True)
        (out / f"{i:02d}.log").write_text(result.stderr)
        if result.stdout.strip():
            (out / f"{i:02d}.json").write_text(result.stdout)
        if result.returncode or "status=0/SUCCESS" not in result.stderr:
            sys.exit(f"Stopped at step {i}. See {out / f'{i:02d}.log'}")
        data = json.loads(result.stdout)
        check(data, trial, pool)
        if args.series == "sustained" and data["newConnections"] != 64:
            sys.exit(f"Stopped at step {i}: the comparison requires exactly 64 rider connections.")
        row = summary(data)
        with (out / "passed.csv").open("a", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=row.keys(), lineterminator="\n")
            if i == 1:
                writer.writeheader()
            writer.writerow(row)
        print(f"GET/GPS p95: {row['get_p95_ms']}/{row['gps_p95_ms']} ms, "
              f"group {row['total_pct']}%, peak {row['peak_MiB']} MiB", flush=True)


if __name__ == "__main__":
    main()
