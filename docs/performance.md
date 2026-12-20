# Local backend benchmark

From the repository root with Bun 1.5.0 and dependencies installed:

```sh
bun run build
bun run build:server
bun run benchmark
```

The first two commands prepare `frontend/dist` and `dist/aayo`. Repeat just
`bun run benchmark` to sample the same build again. It prints JSON to stdout.
It takes no target URL and starts its own `./dist/aayo --demo` on an ephemeral
`127.0.0.1` port. Each run uses a new file-backed SQLite database under
`.artifacts/benchmark/YYYY-MM-DD/run-*/` (UTC). The driver stops the child
and removes the run directory on exit. Startup has a 15 s deadline, each
read has a 2 s timeout, and shutdown allows 5 s before a forced stop.

## What the numbers mean

- **Startup** runs from immediately before spawn through verification of the
  first gzip `/api/live` response. This includes loading web assets, creating
  the database, provisioning 600 devices and accepting their first simulated
  GPS reports over HTTP. The process and database are new; OS caches may be warm.
- **Rider reads** request the full live snapshot at 60 evenly spaced slots/s
  for 5 s of warmup and a separate 15 s measurement. The simulator continues
  sending staggered HTTP reports on a nominal 10 s cycle per device. The
  server can reuse compressed snapshots. The driver skips slots delayed by a
  full interval or blocked by eight outstanding requests (`missed`).
- **Latency** uses nearest-rank percentiles of successful reads from dispatch
  through body download, gunzip, JSON parsing and fleet checks. It excludes
  scheduling delay. The success rate includes time draining outstanding reads.
  HTTP, timeout, compression, parsing and validation errors count as `failures`.
- **Freshness** requires 600 distinct vehicles per successful read, each with
  a GPS timestamp aged 0–45 s at the client. `oldestMs` is the largest age
  observed. `updated` counts vehicles whose timestamps advanced between the
  first and last successful reads of that phase. Read failures or fewer than
  600 updates in the measured phase cause a nonzero exit. This comparison
  cannot detect every dropped intermediate report.
- **Resources** cover the server process including its simulator, excluding
  the reader. Linux `/proc` supplies user plus system CPU ticks across the
  measured phase, ending RSS and the process high-water mark through that
  point. CPU uses `getconf CLK_TCK` and 100% denotes one core. Unavailable
  counters appear as `null`.

## Example run · 2026-12-20

One local run with Bun 1.5.0, Linux 7.0.0-48-generic x86-64, ext4 and an
Intel Core Ultra 7 270K Plus. The fixture was a copy of the compiled demo
(SHA-256 `da64e52b25043a4252f96b391c23076b39701013df0841f73aacaac43b777006`)
and frontend build (`index-lg2V_jx6.js`) available during development.

Startup took **181.75 ms**. All 300 warmup reads succeeded. The measured
window completed **900/900 reads** (60/s), with zero missed slots and zero
failures. Latency was **0.67 ms p50** and **1.47 ms p95**. All 600 vehicles
advanced; the oldest observed fix was 11,077 ms old. The server used 0.23 CPU
seconds (1.53% of one core), ending at 45,588 KiB RSS with a 52,180 KiB peak.

| Response | Encoding | Body bytes |
| --- | --- | ---: |
| `/api/live` (first snapshot) | gzip | 13,713 |
| `/api/network` | gzip | 11,656 |
| `/valley.json` | gzip | 583,063 |
| `/streets.json` | gzip | 657,137 |
| `/` | identity | 778 |

Sizes count encoded bytes before decompression, checked against
`Content-Length` when present. They exclude headers and transport overhead.
The HTML row excludes linked assets. Snapshot size varies with GPS data.

This short, fixed-rate loopback sample measures one build on a shared host.
It does not establish maximum throughput, concurrent rider capacity, long-run
memory use, browser rendering time or latency over a mobile network.
