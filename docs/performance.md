# Local performance measurements

The measurements below describe the builds and datasets named in each
section. The [default demo](simulation.md) now uses 307 senders.

The [backend benchmark](../tools/benchmark.ts) measures a compiled server
under a fixed load. The [browser measurements](#browser-measurements) cover
cold page loads, search and map gestures. For the default fleet size and
the service assumptions, see [simulation](simulation.md).

## Shared local service · 26 December 2026

### Cold rider map

The clearest change was when a rider could see the streets. In throttled
phone emulation the Valley overview appeared about 630 ms earlier and
local roads about 710 ms earlier. Initial resource bodies were 7.6%
smaller. The stop board appeared 24 ms later and the first vehicle marker
6 ms later. For both, the ranges of the two samples overlapped.

Both builds used the [48-route practice service](simulation.md#shared-local-service)
with 530 vehicles, 306 managed GPS senders and the walking graph. The first
build used gzip and started geography after mounting the interface. The
second negotiated Brotli and [started the overview](architecture.md#caching-and-drawing)
as soon as the catalogue was available. It also included changes to search,
trip planning, ride guidance and the public guides.

| Observation | Phone before | Phone after | Desktop before | Desktop after |
| --- | ---: | ---: | ---: | ---: |
| Stop board heading (ms) | 1,308 | 1,332 | 56 | 55 |
| First vehicle marker (ms) | 1,437 | 1,443 | 85 | 87 |
| Valley overview (ms) | 2,137.5 | 1,511.7 | 119.6 | 78.1 |
| Local roads (ms) | 2,615.6 | 1,901.8 | 153.9 | 137.1 |
| Encoded resource bodies (bytes) | 544,163 | 503,017 | 610,905 | 567,205 |
| Used JS heap after load (KiB) | 11,620 | 11,762 | 12,107 | 9,143 |
| Open search (ms) | 63 | 67 | 18 | 20 |
| Choose Dhulikhel from Koteshwor (ms) | 37 | 36 | 10 | 9 |

These are medians of five fresh Chromium 161 contexts per size and build on
Linux x64. Alternate the two sizes and open `/` on loopback each time.
For the phone, use 390 × 844, touch, scale factor 2, 4× CPU throttling,
100 ms latency, 250,000 bytes/s down and 125,000 bytes/s up in Chrome
DevTools Protocol. Desktop used 1280 × 800 at scale factor 1 without
throttling. The fleet kept moving. The builds ran separately on a shared
host. There were no page exceptions in these 20 loads. In the five phone
loads per build, local roads appeared in 2.59–2.73 s before and 1.90–1.92 s
after. These are browser measurements on a desktop CPU. Heap snapshots
depend on when the browser collects garbage.

- Observe the first `.stop-head h1` and `.map-bus` insertions and the first
  and last `clearRect` on the street canvas during startup. These times
  start at navigation and approximate rendering. Once markers, the base
  canvas and a local tile are present, wait for fonts and another 200 ms.
  Sum Resource Timing `encodedBodySize`, excluding the navigation document
  and headers. The second build's main script was 132,004 bytes, the early
  query script 13,566, the stylesheet 14,416 and the overview 97,371.
  The Ratna Park phone view needed one additional 41,977-byte road tile.
  Walking tiles and the routing worker were absent from the initial load.
- Measure search from the button click through two animation frames. Select
  Koteshwor, open **Where to?** and search for Dhulikhel. Time selection
  through insertion of `.trip-meta`. These small differences can fall
  within normal frame and scheduling variation.
- In one desktop sample per build, observe the idle map for 10.9 s after
  loading. Both received two further live responses. Neither sample redrew
  the streets or had a frame interval over 25 ms. The overlay redrew five
  times before and twice after. Intermediate builds ranged from two
  to seven. The fleet and GPS expiry times differed across runs. These short
  samples do not establish a reduction in drawing work or power use.

### Route search

With Bun 1.5.0, compare five batches of 1,200 calls to
[`plan()`](../packages/transit/src/planner.ts) on the 210-stop practice
catalogue. Use 530 scheduled units at 2026-01-01 00:00 UTC. Build the board
once, then repeat with an empty board for the untimed fallback. For call
`i` starting at zero, use catalogue indices `i % 210` and
`(73 * i + 13 + floor(i / 210)) % 210`. Exclude setup and result checks
from each timing.

Skipping continuations that cannot beat a complete trip reduced the
median of the five p50s from **0.393 to 0.206 ms** with times and
**0.220 to 0.107 ms** without. The aggregate of arrival, rounded ride
duration, fare and leg count agreed in every batch. The separate
[reference journeys](verification.md#local-checks--26-december-2026)
check each pair against the scheduled model.

### Service under load

The [compiled benchmark](#repeat-the-backend-benchmark) uses a separate
42-route demo with 600 reporting vehicles, gaps disabled and gzip reads.
All four samples completed 900/900 measured reads at 60/s with all 600
timestamps advancing. The final sample had no missed slots or failures.

| Build | Startup (ms) | p50 (ms) | p95 (ms) | Oldest fix (ms) | End RSS (KiB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before | 179.41 | 1.26 | 2.71 | 11,082 | 68,308 |
| After search and map changes | 204.36 | 1.08 | 2.91 | 11,133 | 68,252 |
| After rider component changes | 175.06 | 0.82 | 1.28 | 11,070 | 69,132 |
| After guide and arrival changes | 180.70 | 2.45 | 3.34 | 11,086 | 69,632 |

The spread across short runs makes a backend speedup uncertain. In a
separate [standalone worker test](service.md#standalone-gps-worker),
all 307 senders updated during nine bursts of 500 reads. The isolated
repeat took 25 ms at p95 and 30 ms maximum, with a 10,036 ms oldest
sample. A concurrent run reached 33 ms at p95 and 36 ms maximum.
Neither exercise measures public capacity or cellular latency.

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

## Linux builds

The server with [diversion recovery](verification.md#when-a-tempo-diverts-via-sundhara)
at `7cec333` was 80,862,160 bytes (SHA-256
`2c3e84e3292c8cf035da0b7573408e3aac11e695b1f7f305a22fd42bb89a466b`).
Two builds from the checkout and a build from a clean source archive
matched. The exported routes and stops matched `98707a8`.

The Linux server at `98707a8` was 80,845,776 bytes (SHA-256
`d6947e818cd79e4d63ac062c9effff8a7e8927cc5078753f6cd7183116ac2271`).
It matched `b2ae1a9`, which added [language selection at registration](verification.md#rider-preferences-and-nearby-alternatives).
The following change to the guest sign-in page affected only the website.

## Three runs · 2026-12-21 UTC

The three consecutive runs below used `98707a8`, Bun `1.5.0+9749a871a`,
SQLite 3.54.1, Linux 7.0.0-48-generic x86-64, ext4 and an Intel Core
Ultra 7 270K Plus. The machine was shared with other GPS trials.

Each run completed **300/300 warmup and 900/900 measured reads**. There
were no missed slots or failures. All 600 vehicles advanced during every
measured window. The simulator's nominal load was 60 GPS reports/s,
in addition to the 60 rider reads/s.

| Run | Startup (ms) | Read p50 (ms) | Read p95 (ms) | Oldest fix (ms) | CPU (% of one core) | End RSS (KiB) | Peak RSS (KiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 149.87 | 0.97 | 1.93 | 11,066 | 2.67 | 59,236 | 66,224 |
| 2 | 149.43 | 1.06 | 2.18 | 11,065 | 2.47 | 59,472 | 66,544 |
| 3 | 152.90 | 1.07 | 1.99 | 11,115 | 2.53 | 57,212 | 65,772 |

Three earlier runs at `d8facba` completed the same workload with read
p95 of 2.40, 2.00 and 2.56 ms. That server matched the build at `81af97b`
with the [GPS bend correction](verification.md#gps-on-a-bend-near-telkot).
These short loopback samples cannot establish maximum throughput, concurrent
rider capacity, long-run memory use or cellular network latency.

### Live GPS and passenger requests together

We ran the compiled live server over local HTTP with 530 authenticated
test devices. The simulator in the server was off. We
staggered the senders in 50 groups per ten seconds. During the drive we
[interrupted GPS on S6](verification.md#when-a-whole-route-loses-gps)
for 33 cycles. The other 517 devices kept reporting.

One client scheduled 60 full-feed requests per second for 380 seconds.
This models 300 readers polling every five seconds, each making 76 reads.
The requests shared a client and the server's one-second snapshot cache.
Six additional guest phone views each read the feed 74 times. Their reads
and two control reads are outside the table.

| Revision | Request | Count | p50 (ms) | p95 (ms) | Maximum (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| `d8facba` | GPS report, including the first 530 | 20,241 | 1.157 | 2.126 | 23.822 |
| `d8facba` | Public feed under load | 22,800 | 0.686 | 1.436 | 19.999 |
| `98707a8` | GPS report, including the first 530 | 20,241 | 1.470 | 3.594 | 25.703 |
| `98707a8` | Public feed under load | 22,800 | 0.745 | 1.801 | 22.762 |
| `7cec333` | GPS report, including the first 530 | 20,241 | 1.215 | 2.687 | 23.941 |
| `7cec333` | Public feed under load | 22,800 | 0.673 | 1.430 | 20.940 |

All scheduled requests completed. At `d8facba`, dispatch lag for the
reader was 1.667 ms at p95 and 9 ms at most. At `98707a8` it was
1.667 ms at p95 and 10 ms at most. At `7cec333` it was 1.333 ms at p95 and
12 ms at most. The times above start at dispatch and
include reading and checking the response. The reader decompressed and
parsed each body, compared a digest for repeated snapshots and checked
the vehicles in each new snapshot. We used nearest-rank percentiles and
no warmup. The oldest reading from the other routes was 11,267 ms at
snapshot time at `d8facba` and `7cec333`, and 11,283 ms at snapshot time at
`98707a8`. This measures local work on a shared host. It does not
test 300 separate phones, internet connections or a public proxy.

### Ten minutes of live ingestion

In two [HTTPS rehearsals](verification.md#ingestion-recovery-and-private-delivery)
at `3591e2c`, the compiled server ran in live mode behind a local Caddy
proxy. Each time, an external test client registered 530 synthetic devices
and sent 50 groups every ten seconds for 60 cycles. The client used up to
12 connections for reports. Times run from sending the request through
receiving the body, before decompression. They include the first readings
and the restart and restore checks. There was no warmup. The second run
also saved synthetic batch times and distances to verify the schedule.

| Request | Count | p50 (ms) | p95 (ms) | Maximum (ms) |
| --- | ---: | ---: | ---: | ---: |
| GPS report | 33,390 | 1.76 | 5.40 | 28.81 |
| Public snapshot | 605 | 1.54 | 3.04 | 5.65 |
| GPS report, second run | 33,390 | 1.48 | 4.45 | 62.75 |
| Public snapshot, second run | 605 | 1.28 | 2.35 | 5.25 |

With ten-second sampling during the first drive, server RSS ranged from
57,796 to 86,704 KiB and ended at 64,068 KiB. The SQLite database grew
from 360,448 to 372,736 bytes. The write-ahead log occupied 4,136,512
bytes at every sample. In the second drive RSS ranged from 60,772 to
78,104 KiB and ended at 63,816 KiB. Other browser and emulator checks ran
on the same Linux host during these trials.

### Following every route over HTTPS

The longer [live rehearsals](verification.md#following-every-route-in-live-mode)
used the same 530-device client for 930 ten-second cycles each. The request
counts include the initial batch, restart and backup restoration. A separate
reader sampled the public feed about once a second. These are round-trip
times on the shared Linux host, including Caddy and local TLS.

| Revision | Request | Count | p50 (ms) | p95 (ms) | Maximum (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| `81efd14` | GPS report | 494,490 | 1.41 | 3.85 | 66.85 |
| `81efd14` | Public snapshot | 9,305 | 1.29 | 2.93 | 11.48 |
| `81af97b` | GPS report | 494,490 | 1.44 | 3.99 | 63.64 |
| `81af97b` | Public snapshot | 9,305 | 1.30 | 3.26 | 13.65 |
| `98707a8` | GPS report | 494,490 | 1.63 | 4.81 | 35.34 |
| `98707a8` | Public snapshot | 9,305 | 1.32 | 3.96 | 7.64 |
| `7cec333` | GPS report | 494,490 | 1.30 | 3.28 | 43.92 |
| `7cec333` | Public snapshot | 9,305 | 1.23 | 2.63 | 6.47 |

Each run included 931 storage and memory samples taken ten seconds apart.
The database retained only the latest position per vehicle. In the
completed run at `7cec333`, the write-ahead log grew by two frames
between the 10- and 20-second samples and then stayed at 4,136,512 bytes.
The first two drives overlapped on the shared host. Other workloads can
affect timings and resident memory. The table excludes [interrupted
drives](verification.md#interrupted-drives).

| Revision | Database, first → last (bytes) | Write-ahead log (bytes) | Server RSS range (KiB) | Final RSS (KiB) |
| --- | ---: | ---: | ---: | ---: |
| `81efd14` | 356,352 → 376,832 | 4,140,632 | 62,112–95,296 | 63,272 |
| `81af97b` | 356,352 → 376,832 | 4,136,512 | 45,916–95,732 | 46,892 |
| `98707a8` | 360,448 → 380,928 | 4,132,392 | 47,712–88,000 | 48,640 |
| `7cec333` | 360,448 → 380,928 | 4,128,272 → 4,136,512 | 50,760–94,232 | 52,176 |

## Bytes over HTTP

The following gzip measurements are from the earlier 40-route, 192-stop
network. See the [cold rider map](#cold-rider-map) for the later practice build.

On a 390 × 844 phone the Ratna Park board needed **147,407 bytes** of
[map data](geography.md#downloads-and-browser-delivery), down 74.7% from
583,063 bytes. The Sankhu → Aakashdhara trip starts farther out and needs
only the 104,412-byte overview. Zooming to street level at Ratna Park
adds 74,061 bytes for the detail index and one tile. These counts exclude
the script, styles, fonts and transit data.

With browser caching disabled, open each `/?stop=<id>` and `/routes?line=<id>`
in Chromium at 390 × 844 with device scale factor 2. Sum `encodedBodySize`
for the map JSON responses after rendering. Across the 192 stop boards
the median was 170,880 bytes and the maximum 217,824 bytes (one to five
local tiles). Of 40 route views, 28 used only the overview. The largest
route view fetched nine local tiles and needed 296,240 bytes in total.

Fetching every index and tile across the Valley would transfer 723,764
bytes in 62 requests. That is 41.6% smaller than the two original downloads
(1,240,200 bytes) and 1.3% larger than the two encoded files before tiling
(714,753 bytes). A long pan can incur extra round trips, and groups at the
edge of the view may contain roads outside it.

| Response | Body bytes | Delivery |
| --- | ---: | --- |
| `/` | 856 | Identity, HTML only |
| `/assets/queries-C2qKsR6a.js` | 8,005 | Gzip, initial data requests and query cache |
| `/assets/app-COoYhqyH.js` | 147,750 | Gzip, initial interface |
| `/assets/app-Alg4xWW7.css` | 14,737 | Gzip, initial styles |
| `/assets/AccountPage-CoQ0o3zH.js` | 5,466 | Gzip, account form and settings, on demand |
| `/assets/Tracker-C-Wn7tee.js` | 6,584 | Gzip, phone sender, on demand |
| `/assets/Suggest-zwGY2xuy.js` | 3,987 | Gzip, suggestion form, on demand |
| `/api/network` | 25,427 | Gzip, pilot catalogue |
| `/api/live` | 16,533 / 16,501 / 16,427 | Gzip, first 600-vehicle snapshot of each run |
| `/assets/valley-dbe9104300b32828.json` | 104,412 | Gzip, overview and local tile index |
| `/assets/local-313e4cae7f78aa5b.json` | 42,995 | Gzip, local roads at Ratna Park; all 30 tiles total 239,696 |
| `/assets/streets-bbb223d566e6d2e7.json` | 25,025 | Gzip, street labels and detail tile index |
| `/assets/detail-2b7521510161c769.json` | 49,036 | Gzip, detail at Ratna Park; all 30 tiles total 354,631 |
| `/valley.json` | 583,063 | Gzip, original base download |
| `/streets.json` | 657,137 | Gzip, original detail download |
| `/licenses.txt` | 4,151 | Gzip, on demand |

These are individual bodies, excluding HTTP headers and transport overhead.
The [transfer action](verification.md#finding-the-next-ride-on-the-map)
and [completed trip check](verification.md#reopening-an-old-vehicle-link)
between `a7635d1` and `3591e2c` added 336 bytes to the compressed initial
script and 99 bytes to the compressed styles. The [Nepali time fallback](verification.md#nepal-time-on-a-phone-set-to-another-region)
at `81efd14` added 72 bytes to the compressed script. Holding the displayed
position during a [late report](verification.md#when-the-next-gps-report-runs-late)
at `1803c1b` added five more. The query script and all map files were unchanged.
The [change to GPS matching](verification.md#gps-on-a-bend-near-telkot) at
`81af97b` left all 92 web files unchanged. From there to `b552c7c`, sharing
the clock formatter with the driver and [waiting for movement](verification.md#a-parked-phone-at-ratna-park)
added 12 compressed bytes to the initial script and 74 to the phone sender.
At `8b41314`, listing [rides to the first change](verification.md#when-only-the-first-ride-has-a-time)
added 785 compressed bytes to the initial script and 43 to its stylesheet.
The compressed phone sender shrank by three bytes.

From `8b41314` to `a89637e`,
[returning from a private suggestion](verification.md#returning-to-a-ride-after-a-suggestion)
added 641 compressed bytes to the initial script, eight to the stylesheet
and 89 to the suggestion form. [Switching vehicles](verification.md#switching-vehicles-on-a-planned-ride)
and [fitting the controls on short screens](verification.md#short-phones-and-screen-cutouts)
at `d8facba` added a further 1,356 compressed bytes to the initial script
and 763 to the stylesheet. The [account changes](verification.md#rider-preferences-and-nearby-alternatives)
added 26 compressed bytes to the account page. They also changed the names
of imported files, adding seven compressed bytes to the initial script.
From `98707a8` to `7cec333`, [preserving the rider's direction during a
diversion](verification.md#when-a-tempo-diverts-via-sundhara) and checking
for missed GPS updates on return added 171 compressed bytes to the
initial script and 119 to the stylesheet.
The query script and map downloads stayed the same.

Compared with `7cec333`, [refreshing after switching apps](verification.md#switching-apps-during-a-gps-update),
keeping keyboard focus, explaining **Due** and [fitting enlarged text](verification.md#larger-text-on-a-phone)
added 50 compressed bytes to the query script, 1,104 to the initial
interface and 711 to its stylesheet. The account and operator styles
grew by 51 and 187 compressed bytes respectively. These load on demand.
All 60 road tiles, both indexes and the original map downloads matched.

The smallest tiles (1 KiB or less) use identity encoding.
Snapshot size changes with vehicle data. Fonts, icons and lazy-loaded screens
are separate requests. The script, styles and notices were measured with
additional `Accept-Encoding: gzip` requests to the compiled demo. The server
uses Bun gzip level 4; [geography checks](geography.md#rebuild) use Python
gzip level 9, so their byte counts differ.

The [browser cache test](../e2e/map.spec.ts) opens the default view, zooms
into street detail and back out, then zooms in again. It checks for repeated
requests and verifies hashes, cookie and referrer omission and empty `304`
responses on the two indexes and sampled road tiles. The script and map
assets use one-year immutable caching; the live feed sends `no-store`.
All page requests in that flow stay on the app origin. On a separate reload
through a local proxy at `ab2c2ed`, Chromium and Firefox reused the overview and the
local tile and revalidated the catalogue. WebKit fetched all three again
with `200` responses.

## Browser measurements

Unless specified, these checks used headless Chromium 161.0.8219.4 via
Playwright 1.66.1 on the same Linux host, using the built website. These
diagnostics are sensitive to frame scheduling, browser versions and
background load.

### First departures and streets

Use a fresh 390 × 844 touch context at device scale factor 2 for each load.
Run the compiled 530-vehicle demo on loopback. In Chrome DevTools Protocol,
set 4× CPU throttling, 150 ms latency, 200 KiB/s down and 90 KiB/s up.
Open `/` (Ratna Park) and `/plan?from=sankhu&to=aakashdhara` in turn.
For a paired comparison alternate which build goes first for each URL.
Each comparison used eight cold loads per URL per build, 32 navigations
in total, without warmups.

The table gives median milliseconds from navigation start. A `MutationObserver`
recorded the first `aside`, the first `.departure` or `.leg-time` and the
first width assigned to the base canvas after `paintBase`. The frame column
allows two more `requestAnimationFrame` callbacks after the timed result.
These are browser events; actual display time can differ. For the stop
board, a microtask after the next canvas repaint recorded when local roads
had drawn. The trip needed only the overview.

#### Current pilot

At `98707a8`, eight fresh loads per page on the 150 ms profile gave these
medians. All 16 loads made one initial request each for the session, catalogue,
GPS and overview. The stop board also fetched one local tile.

| Page | First timed result (ms) | Two frames later (ms) | Overview (ms) | Local roads (ms) |
| --- | ---: | ---: | ---: | ---: |
| Stop | 1,534 | 1,642 | 2,517 | 3,115.5 |
| Trip | 1,531 | 1,625.5 | 2,520 | — |

All eight trip loads showed both timed legs and a change at Chabahil for
M6. Both recommended rides required a future turnaround. The map correctly
showed no approaching vehicles in those eight snapshots. In an earlier run
at `d8facba`, seven of eight loads showed one approaching vehicle. The
map depends on where the vehicles are when the test starts. See the
[15-minute replay](verification.md#crowded-maps) for checks with vehicles
approaching and with none.

#### Starting requests during the interface download

At `1f6687b` the browser waited for the interface bundle before reading
transit data. At `5e96f3f`, a small [startup script](../frontend/src/queries.ts)
starts all three reads together on rider pages. React reuses the same
TanStack Query cache. The session check can supply a saved home stop before
the map requests streets for the wrong neighbourhood.

| Latency | Page | First timed result (ms) | Two frames later (ms) | Overview (ms) | Local roads (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| 150 ms | Stop | 1,760.5 → 1,501 | 1,862.5 → 1,610 | 2,854.5 → 2,504.5 | 3,247 → 3,103 |
| 150 ms | Trip | 1,754 → 1,495.5 | 1,844.5 → 1,573.5 | 2,864 → 2,502 | — |
| 562.5 ms | Stop | 3,137.5 → 2,411 | 3,301 → 2,559.5 | 4,704.5 → 3,871.5 | 5,516.5 → 4,915 |
| 562.5 ms | Trip | 3,122.5 → 2,422 | 3,258 → 2,540.5 | 4,710 → 3,852.5 | — |

The second profile used 1,474.56 Kibit/s down, 675 Kibit/s up and the
same CPU throttling. On the stop board the median catalogue request
started at 497.5 ms instead of 1,227 ms under the first profile, and
1,345.5 ms instead of 2,142.5 ms under the second. All 64 loads made
one initial request each for the session, catalogue, GPS and overview.
None requested street-level detail. The stop board needed one local tile.

#### Earlier map changes

These comparisons used the earlier 24-line pilot and the 150 ms profile.

| Comparison | Page | Panel | Timed result | Two frames later | Base map drawn |
| --- | --- | ---: | ---: | ---: | ---: |
| Serial → parallel GPS and catalogue (`f1f6f42` → `5d12004`) | Stop | 1,451.5 → 1,532 | 1,792.5 → 1,532 | 1,811 → 1,629 | 5,233 → 5,228 |
| Same | Trip | 1,455.5 → 1,534 | 1,794.5 → 1,534 | 1,808 → 1,617.5 | 5,243.5 → 5,233 |
| Absolute → encoded paths (`5d12004` → `c72a48f`) | Stop | 1,538.5 → 1,531.5 | 1,539 → 1,532 | 1,631.5 → 1,616.5 | 5,239 → 3,999.5 |
| Same | Trip | 1,533 → 1,542.5 | 1,533 → 1,543 | 1,611 → 1,617.5 | 5,228 → 4,022.5 |
| Encoded paths → nearby tiles (`a806f1f` → `ab2c2ed`) | Stop | 1,528.5 → 1,538 | 1,528.5 → 1,538 | 1,616 → 1,631 | 3,997 → 2,599 |
| Same | Trip | 1,528 → 1,538 | 1,528.5 → 1,538 | 1,611 → 1,628 | 3,993.5 → 2,594.5 |

Parallel reads delayed the initial panel by about 80 ms and brought the first
timed result forward by about 260 ms. Encoding the paths saved about 1.2 s
on street drawing. With tiles, the **first** drawing is an overview. On
Ratna Park the browser then fetched one tile and finished the local roads
at **3,025.5 ms** median, 971.5 ms earlier than the previous complete view.
Both pages showed the first timed result 9.5 ms later in this comparison.

Each load made one initial catalogue, GPS and base map request before
measurement ended. None fetched street detail or briefly reported an
unavailable connection. An earlier HTML preload downloaded the catalogue
twice in WebKit. The current implementation shares queries between the
startup script and the interface instead.

### Mobile diagnostics

Lighthouse 13.9.1 used headless Chrome 159 on the same host at 412 × 823,
device scale factor 1.75. Run the two URLs above on loopback three times
each in alternating order, with a fresh browser for each run. Use the
default mobile profile, first with `--throttling-method=simulate`, then
`--throttling-method=devtools`. The latter applies throttling in Chrome.
Its network settings differ from the Playwright measurement above.

| Method and page at `98707a8` | Performance | Largest contentful paint (ms) | Total blocking time (ms) | Layout shift |
| --- | ---: | ---: | ---: | ---: |
| Simulated, stop | 99 | 1,750 | 65 | 0 |
| Simulated, trip | 99 | 1,730 | 66.5 | 0 |
| DevTools, stop | Unavailable | 2,514 | Unavailable | 0 |
| DevTools, trip | 93 | 2,521 | 52 | 0 |
| DevTools, longer trace, stop | 93 | 2,518 | 17 | 0.001 |

Each row gives the median of three runs. All 15 scored 100 for accessibility,
best practices and SEO, with no target-size findings. Simulated performance
scores ranged from 99 to 100. Lighthouse identified the search prompt or
trip total as the largest contentful paint. Use the canvas measurements
above to judge when streets appeared.

All three default DevTools stop recordings ended about 4.27–4.28 seconds
after the last task of at least 50 ms. Lighthouse requires five seconds
and reported `NO_TTI_CPU_IDLE_PERIOD`, leaving performance and total
blocking time unavailable. To collect the longer traces, repeat the stop
runs with `pauseAfterFcpMs` raised from 5,250 to 11,000. Keep throttling and
quiet-window settings the same. All three longer recordings and all three
DevTools trip runs scored 93.

Separately, the Long Tasks API recorded tasks in eight fresh Chromium
loads using the Playwright settings above. Each page ran twice at both
530 and 2,000 vehicles, through 500 ms after the second GPS response.
The longest task was 102 ms. These short samples cannot establish
responsiveness on a physical phone.

### Search

The [search list](../frontend/src/rider/Search.tsx) renders 32 results
per section at first. For a control, build the same source with just
`const batch = 32` changed to `const batch = 2000` to render the whole
list. Both versions received identical captured catalogue and snapshot
responses per case. The pilot had 192 stops and 530 vehicles. The synthetic
catalogue had 20 lines of 100 distinct stops and no vehicles, exercising
the largest supported stop list.

| Case | Open p50 / p95 (ms) | Enter query p50 / p95 (ms) | Initial stop rows |
| --- | ---: | ---: | ---: |
| Pilot, control | 83.8 / 112.0 | 39.4 / 70.6 | 192 |
| Pilot, progressive | 50.0 / 69.1 | 33.9 / 36.1 | 32 |
| 2,000 stops, control | 398.7 / 511.2 | 259.2 / 309.4 | 2,000 |
| 2,000 stops, progressive | 37.8 / 42.2 | 33.5 / 35.7 | 32 |

Use a 390 × 844 touch viewport, device scale factor 2 and 4× CPU
throttling. Wait for network idle and fonts. In a fresh context, open
search, set the input to `an` for the pilot or `Station 1` for the large
catalogue, dispatch one input event and close. Time each open and input
from a frame boundary through two `requestAnimationFrame` callbacks.
Use one warmup and eight measured rounds per context, in control, progressive,
progressive, control order. Each row summarizes 16 measurements by nearest
rank; the p95 is the slowest sample at this size.

The two-frame wait gives a floor near 33 ms here. Opening search took
less time on both catalogues at `98707a8`. In the pilot the p50 input
time fell by 5.5 ms and p95 fell by 34.5 ms. An earlier comparison at `71eb3de`
found a 10.9 ms increase for the same action, so the small pilot shows
no consistent typing advantage. On the larger catalogue, both opening
and entering a query took less time. Scrolling or choosing **Show more**
reveals the remaining results. The [rider tests](../e2e/rider.spec.ts)
exercise keyboard navigation and selection beyond the first batch.

### Visiting every stop in one tab

Open Ratna Park in a fresh headless browser with a 320 × 568
touch viewport, device scale factor 2 and reduced motion. Use the moving
530-vehicle demo. Supply each stop's coordinates to browser geolocation
in catalogue order, select **Nearest stop**, then **Where to?**. Expand
**Direct** and **All stops**, then return home. Allow at least 1.1 seconds
between stops. Each browser showed all 4,130 direct choices and 36,672
rows under **All stops**. Each loaded one document, one session, one
catalogue, one overview and 20 distinct local tiles.

The table shows memory in MiB when the first departure appeared and after
each set of 48 stops. Sum proportional set size (PSS) from Linux
`/proc/<pid>/smaps_rollup` across the browser processes, excluding the
test driver. PSS counts a share of shared pages. The totals include the
browser itself, graphics, caches and the page.

| Revision | Browser | GPS reads | Start | 48 | 96 | 144 | 192 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `98707a8` | Chromium | 43 | 120 | 230 | 236 | 240 | 253 |
| `98707a8` | Firefox | 43 | 334 | 543 | 501 | 555 | 582 |
| `98707a8` | WebKit | 43 | 228 | 506 | 526 | 547 | 557 |
| `d8facba` | Chromium | 43 | 138 | 229 | 254 | 258 | 260 |
| `d8facba` | Firefox | 43 | 335 | 495 | 515 | 528 | 704 |
| `d8facba` | WebKit | 43 | 226 | 515 | 547 | 555 | 555 |

In a second run with motion enabled, visit all 192 stops three times
without reloading. Each browser made 129 GPS requests, fetched the same
21 map files once each and returned the expected lists on all 576 visits.
These are the PSS readings in MiB after each pass and the highest reading
when sampling every 12 stops:

| Revision | Browser | Start | 192 | 384 | 576 | Sampled peak |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `98707a8` | Chromium | 121 | 262 | 283 | 301 | 309 |
| `98707a8` | Firefox | 340 | 745 | 620 | 654 | 831 |
| `98707a8` | WebKit | 226 | 577 | 595 | 598 | 607 |
| `d8facba` | Chromium | 122 | 259 | 282 | 301 | 303 |
| `d8facba` | Firefox | 349 | 751 | 649 | 639 | 840 |
| `d8facba` | WebKit | 233 | 598 | 591 | 603 | 619 |

We ran these checks one engine at a time on a shared host. In separate
WebKit runs we loaded a new document for each stop. After 24 stops at
`98707a8`, PSS was 800 MiB with the normal clock, 1,873 MiB with Playwright's
`setFixedTime` and 2,009 MiB with both a fixed clock and a replayed feed.
The readings at `d8facba` were 923 MiB, 1,886 MiB and 2,006 MiB respectively.
Longer runs with the normal clock reached 1,246 MiB after 72 full navigations
at `98707a8` and 1,321 MiB after 72 full navigations at `d8facba`.

In an earlier trial, two concurrent fixed-clock checks were stopped under memory pressure.
The [full list checks](verification.md#finding-a-ride-without-a-route-code)
then ran in sequence, renewing the WebKit context every 15 loads. These
samples cannot establish a memory limit for a phone or exclude growth
in longer sessions.

In a previous run at `b552c7c`, final PSS after
192 visits with reduced motion was 260, 565 and 547 MiB in Chromium,
Firefox and WebKit respectively. After 576 visits with motion enabled it
was 276, 620 and 637 MiB. The WebKit control with 72 full navigations ended
at 1,319 MiB. The variation between trials is one reason to distinguish
browser memory from the JavaScript heap.

#### Selecting a moving vehicle at every stop

In a fresh Chromium tab, open each stop in English, then again in Nepali,
using simulated geolocation. Tap a departure more than 35 seconds away,
check the vehicle, boarding stop and map, then return to the stop and
Ratna Park. Each run loaded one document. A separate calculation from
the route geometry, speeds, waits and fleet spacing checked 1,668 direction
rows and 3,336 rounded estimates per run. This checks the demo schedule only.

- At `7cec333` the 384 visits took 702 seconds and used 140 GPS reads.
  The rider selected 257 different vehicles. In 66 selections the vehicle
  still had to turn around. Departure times differed from the independent
  calculation by at most 1.19 ms. This run overlapped other browser and
  fleet tests, so elapsed times are unsuitable for comparing builds.
- At `98707a8` the 384 visits took 628 seconds and used 126 GPS reads.
  The rider selected 270 different vehicles. In 75 selections the vehicle
  still had to turn around. Departure times differed from the independent
  calculation by at most 1.42 ms.
- At `d8facba` the 384 visits took 651 seconds and used 131 GPS reads.
  The rider selected 280 different vehicles. In 69 selections the vehicle
  still had to turn around. The difference was at most 1.27 ms.

With two forced garbage collections on the home screen every 48 visits,
Chromium reported 9.77 MiB of JavaScript heap in use after 48 visits at
`7cec333`, 9.76 MiB at `98707a8` and 9.72 MiB at `d8facba`.
All three runs measured 10.43 MiB after
192 and 10.65 MiB after 384. This counts the page's JavaScript heap
separately from the browser process memory above.

A longer run at `b552c7c` repeated that route through the stop list three
times in each language. Those 1,152 visits took 1,849 seconds in a single
document, with 370 GPS reads. Selections covered 446 vehicles, including
224 later runs after a turnaround. The independent timetable check covered
5,004 direction rows and 10,008 estimates. The maximum departure difference
was under 1.54 ms. With the same collection procedure, heap in use was
10.67 MiB at 384 visits, 10.88 MiB at 768 and 11.01 MiB at 1,152.

### Map gestures

At 1440 × 900 the first tiled build repeatedly changed which roads it
requested as a small zoom crossed a tile boundary. This repainted the
entire street canvas up to 40 times in 40 wheel events. The [renderer](../frontend/src/map/useStreets.ts)
now selects roads for the same buffered area it draws. It moves or scales
that canvas until the viewport goes outside it, the scale reaches 1.32×
or the map resizes. After 130 ms without another zoom change it redraws
at full resolution if the scale changed.

Open Ratna Park, replay a fixed 530-vehicle snapshot and wait for fonts and
network idle. Without CPU throttling, dispatch 40 wheel events at the map
centre on consecutive animation frames, alternating `deltaY` between 30
and −30. Discard the first four intervals. Count street canvas clears
through the next two frames, then allow 250 ms for redraw. Run the builds
in both orders at device scale factor 1. Ranges cover the two runs.

| Desktop browser | Median interval (ms), `5fc45a0` → `0ce8b98` | Clears during gesture | Extra local tiles |
| --- | ---: | ---: | ---: |
| Chromium | 34.2–34.6 → 16.7 | 38 → 0 | 3 → 0 |
| Firefox | 38–39 → 17 | 36–38 → 0 | 3 → 0 |
| WebKit | 59.5 → 23–24.5 | 40 → 0 | 3 → 0 |

At `0ce8b98` the map repainted once after each gesture. At `e72a5ef`,
resizing the vehicle counter also triggered an early redraw even if the
map itself stayed the same size. The [browser regression](../e2e/map.spec.ts)
switches languages during a zoom with the browser clock paused.

At 1440 × 900, dispatch `deltaY: -75` at the centre. Check the scale of
the street canvas at 50 and 300 ms. Try four conditions: no intervention,
widen the counter, release the delayed Inter font or change language.
Run each four times in each engine. At `e72a5ef`, 36 of 48 zooms redrew
early. Only the unaffected controls passed. At `da38a32`, all 48 zooms
kept the previous drawing at 50 ms and used the new scale at 300 ms.

In 48 more gestures at 1440 × 900 and 390 × 844, a short zoom kept the
original drawing through 129 ms, then redrew at 130 ms. A second small
zoom restarted the timer. Resizing the map, rotating the viewport or
crossing the 1.32× threshold redrew immediately, even with the clock
paused. Returning to the original scale needed no redraw.

In a separate Chromium run with the moving demo
fleet at `98707a8`, p95 intervals were 17 ms at 320 × 568, 16.8 ms at
390 × 844, 17.1 ms at 640 × 360 and 16.9 ms at 1440 × 900. The three smaller
layouts used device scale factor 2. These intervals measure callback cadence;
they cannot tell whether each frame was displayed.

### Android WebView after a pan

On the [Android 15 emulator](verification.md#android-15-emulator) with
WebView 124 and SwiftShader graphics, a quick **Recenter** tap could
bring up a context menu. The input trace showed a long delay before
the page handled the tap. This also happened after the separate
[fling fix](verification.md#tapping-after-a-drag).

The [map](../frontend/src/map/geography.ts) requests software drawing for
both 2D canvases with the `willReadFrequently` hint when it sees Android
WebView's [default `wv` token](https://android-developers.googleblog.com/2024/12/user-agent-reduction-on-android-webview.html).
A host can override the user agent, and a browser can ignore the hint.
The [browser test](../e2e/map.spec.ts) checks both contexts with the
browser's own user agent and with the same Android string with and
without the token.

To isolate the drawing change, compare two builds with the fling fix.
Replay a fixed 530-vehicle snapshot with reduced motion at Ratna Park
(seven visible vehicles). Using Android input, drag the pin towards the
search bar or pan the map sideways for 100, 300 or 420 ms. Immediately
send a tap or an 80 ms press to **Recenter**. Reload before each gesture.
Try all 12 combinations in a fresh WebView, then reverse the build order
for a second pair of runs.

| Build | Taps accepted | Context menus | Tap dispatch (ms) | Longest frame interval (ms) |
| --- | ---: | ---: | ---: | ---: |
| `9df13e1` | 23/24 | 1 | 106.1 | 659.9 |
| `71eb3de` | 24/24 | 0 | 20.7 | 49.1 |

Times are medians over 24 gestures. Tap dispatch is the difference
between `performance.now()` in the second `pointerdown` listener and
the event timestamp. For each gesture, take the largest interval
between consecutive animation callbacks from before the swipe through
at least 360 ms after the tap. The Long Tasks API reported no tasks of
50 ms or more. These measurements describe the emulator on a shared
host. Physical phones can have different graphics hardware and timing.

Before and after the change, six Android views had matching scale bars,
map bounds and button names. All 36 button centres reached their targets.
The screenshots differed slightly in how the map lines were drawn.
The sample covered Ratna Park at two scales, B19, the Chabahil transfer,
Nagarkot and Pipalmod.

An earlier experiment set the hint on every device with a coarse pointer.
In headless WebKit at 390 × 844 and device scale factor 2, the median
interval during a short pan went from 17 to 60 ms. Reversing the test
order gave 52 ms with the hint and 17 ms without. For each build, drag
the Ratna Park pin 42 CSS pixels sideways and back four times over 40
animation frames. Use a mouse press, synthetic pointer moves and a mouse
release. Discard the first four intervals and combine two runs per build.
With the narrower change, the median in WebKit was 16.5 ms, compared
with 17 ms at `9df13e1`.
