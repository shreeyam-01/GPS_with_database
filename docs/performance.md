# Local performance measurements

The [backend benchmark](../tools/benchmark.ts) measures a compiled server
under a fixed load. The [browser measurements](#browser-measurements) cover
search and map interactions separately. For the default fleet size and
the service assumptions, see [simulation](simulation.md).

## Repeat the backend benchmark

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

## Three runs · 2026-12-20

The three consecutive runs used `d0cf71b`, Bun `1.5.0+9749a871a`, SQLite
3.54.1, Linux 7.0.0-48-generic x86-64, ext4 and an Intel Core Ultra 7
270K Plus. The machine was shared. The executable was 80,665,552 bytes
(SHA-256 `feb9feceefffc8610c7e293880b1a094585cbeadd0b8313c66bc895d47562227`).

Each run completed **300/300 warmup and 900/900 measured reads**. There
were no missed slots or failures. All 600 vehicles advanced during every
measured window. The simulator's nominal load was 60 GPS reports/s,
in addition to the 60 rider reads/s.

| Run | Startup (ms) | Read p50 (ms) | Read p95 (ms) | Oldest fix (ms) | CPU (% of one core) | End RSS (KiB) | Peak RSS (KiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 150.05 | 1.69 | 3.03 | 11,093 | 3.33 | 54,164 | 59,240 |
| 2 | 136.92 | 1.87 | 2.93 | 11,076 | 3.53 | 54,488 | 59,304 |
| 3 | 143.65 | 1.81 | 2.85 | 11,064 | 3.33 | 53,980 | 59,388 |

These short loopback samples cannot establish maximum throughput, concurrent
rider capacity, long-run memory use or cellular network latency.

## Bytes over HTTP

| Response | Body bytes | Delivery |
| --- | ---: | --- |
| `/` | 778 | Identity, HTML only |
| `/assets/index-DSbruxcQ.js` | 133,182 | Gzip, initial script |
| `/assets/index-BX4f0zyH.css` | 10,113 | Gzip, initial styles |
| `/api/network` | 11,690 | Gzip, pilot catalogue |
| `/api/live` | 16,525 / 16,607 / 16,494 | Gzip, first 600-vehicle snapshot of each run |
| `/valley.json` | 583,063 | Gzip, base layer |
| `/streets.json` | 657,137 | Gzip, fetched at street zoom |
| `/licenses.txt` | 3,636 | Gzip, on demand |

These are individual bodies, excluding HTTP headers and transport overhead.
Snapshot size changes with vehicle data. Fonts, icons and lazy-loaded screens
are separate requests. The script, styles and notices were measured with
additional `Accept-Encoding: gzip` requests to the same build. The server
uses Bun gzip level 4; [geography checks](geography.md#rebuild) use Python
gzip level 9, so their byte counts differ.

The [browser cache test](../e2e/map.spec.ts) opens the default view, zooms
into street detail and back out, then zooms in again. It checks that each
layer downloads once, both accept conditional reads with empty `304`
responses, the fingerprinted script is immutable and the live feed sends
`no-store`. All page requests in that flow stay on the app origin.

## Browser measurements

Headless Chromium 161.0.8219.4 via Playwright 1.66.1 on the same Linux
host, using the built website. These diagnostics are sensitive to frame
scheduling, browser versions and background load.

### Search

The control used `frontend/src/rider/Search.tsx` from `1a592b6` in the
same Vite build as the current [search component](../frontend/src/rider/Search.tsx).
Both versions received identical captured catalogue and snapshot responses
per case. The pilot had 145 stops and 530 vehicles. The synthetic catalogue
had 20 lines of 100 distinct stops and no vehicles. Its purpose was to
exercise the largest supported stop list.

| Case | Open p50 / p95 (ms) | Enter query p50 / p95 (ms) | Initial stop rows |
| --- | ---: | ---: | ---: |
| Pilot, control | 58.7 / 62.3 | 33.3 / 34.1 | 145 |
| Pilot, current | 33.2 / 34.0 | 33.4 / 33.7 | 32 |
| 2,000 stops, control | 354.8 / 466.8 | 116.4 / 137.1 | 2,000 |
| 2,000 stops, current | 33.2 / 37.1 | 33.3 / 34.0 | 32 |

Use a 390 × 844 touch viewport, device scale factor 2 and 4× CPU
throttling. Wait for network idle and fonts. In a fresh context, open
search, set the input to `an` for the pilot or `Station 1` for the large
catalogue, dispatch one input event and close. Time each open and input
from a frame boundary through two `requestAnimationFrame` callbacks.
Use one warmup and eight measured rounds per context, in control, current,
current, control order. Each row summarizes 16 measurements by nearest
rank; the p95 is the slowest sample at this size.

The two-frame wait gives a floor near 33 ms here. The main gain is in
opening a large list. Further results are available through scrolling or
**Show more**. The [rider tests](../e2e/rider.spec.ts) exercise keyboard
navigation and selection beyond the first batch.

### Map gestures

With the default demo and no CPU throttle, dispatch 40 wheel events at
the centre of the map on consecutive animation frames, alternating
`deltaY` between 30 and −30. Discard the first four intervals. The median
interval was 16.7 ms for all four layouts. The p95 was 16.8 ms at 390 × 844
and 1440 × 900, and 16.9 ms at 320 × 568 and 640 × 360. The desktop used
device scale factor 1 and the other layouts used 2. These intervals measure
callback cadence; they cannot tell whether each frame was displayed.
