# Local performance measurements

The [backend benchmark](../tools/benchmark.ts) measures a compiled server
under a fixed load. The [browser measurements](#browser-measurements) cover
cold page loads, search and map gestures. For the default fleet size and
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

## Three runs · 2026-12-21 UTC

The three consecutive runs used `d2e0e15`, Bun `1.5.0+9749a871a`, SQLite
3.54.1, Linux 7.0.0-48-generic x86-64, ext4 and an Intel Core Ultra 7
270K Plus. The machine was shared. The Linux executable was 80,845,776 bytes
(SHA-256 `549b88fb325c99a5547aa9919e011e17ef395d20d2caf637ddc2b5001bf41b1a`).

Each run completed **300/300 warmup and 900/900 measured reads**. There
were no missed slots or failures. All 600 vehicles advanced during every
measured window. The simulator's nominal load was 60 GPS reports/s,
in addition to the 60 rider reads/s.

| Run | Startup (ms) | Read p50 (ms) | Read p95 (ms) | Oldest fix (ms) | CPU (% of one core) | End RSS (KiB) | Peak RSS (KiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 143.10 | 2.24 | 3.80 | 11,119 | 4.73 | 59,884 | 66,356 |
| 2 | 141.55 | 2.26 | 3.63 | 11,049 | 4.73 | 58,764 | 65,592 |
| 3 | 155.28 | 2.20 | 3.25 | 11,118 | 4.60 | 59,872 | 67,540 |

These short loopback samples cannot establish maximum throughput, concurrent
rider capacity, long-run memory use or cellular network latency.

## Bytes over HTTP

On a 390 × 844 phone the Ratna Park board needs **147,407 bytes** of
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
| `/assets/queries-Dj-WI6-P.js` | 7,783 | Gzip, initial data requests and query cache |
| `/assets/app-YSkx47Hp.js` | 142,924 | Gzip, initial interface |
| `/assets/app-DEkkcLdS.css` | 12,994 | Gzip, initial styles |
| `/api/network` | 25,427 | Gzip, pilot catalogue |
| `/api/live` | 16,499 / 16,577 / 16,546 | Gzip, first 600-vehicle snapshot of each run |
| `/assets/valley-dbe9104300b32828.json` | 104,412 | Gzip, overview and local tile index |
| `/assets/local-313e4cae7f78aa5b.json` | 42,995 | Gzip, local roads at Ratna Park; all 30 tiles total 239,696 |
| `/assets/streets-bbb223d566e6d2e7.json` | 25,025 | Gzip, street labels and detail tile index |
| `/assets/detail-2b7521510161c769.json` | 49,036 | Gzip, detail at Ratna Park; all 30 tiles total 354,631 |
| `/valley.json` | 583,063 | Gzip, original base download |
| `/streets.json` | 657,137 | Gzip, original detail download |
| `/licenses.txt` | 4,151 | Gzip, on demand |

These are individual bodies, excluding HTTP headers and transport overhead.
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

Headless Chromium 161.0.8219.4 via Playwright 1.66.1 on the same Linux
host, using the built website. These diagnostics are sensitive to frame
scheduling, browser versions and background load.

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

At `d2e0e15`, eight fresh loads per page on the 150 ms profile gave these
medians. All 16 loads made one initial request each for the session, catalogue,
GPS and overview. The stop board also fetched one local tile.

| Page | First timed result (ms) | Two frames later (ms) | Overview (ms) | Local roads (ms) |
| --- | ---: | ---: | ---: | ---: |
| Stop | 1,509.5 | 1,626.5 | 2,483 | 3,080.5 |
| Trip | 1,503.5 | 1,603.5 | 2,479 | — |

All eight trip loads showed both timed legs and a change at Chabahil for
M6. Both recommended rides required a future turnaround. No vehicle on its
current run could make the connection, so no approach marker appeared. See the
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

| Method and page at `d2e0e15` | Performance | Largest contentful paint (ms) | Total blocking time (ms) | Layout shift |
| --- | ---: | ---: | ---: | ---: |
| Simulated, stop | 100 | 751 | 85 | 0 |
| Simulated, trip | 99 | 751 | 106.5 | 0 |
| DevTools, stop | Unavailable | 2,470 | Unavailable | 0 |
| DevTools, trip | 94 | 2,494 | 48 | 0 |
| DevTools, longer trace, stop | 94 | 2,479 | 13 | 0.001 |

Each row gives the median of three runs. All 15 scored 100 for accessibility,
best practices and SEO, with no target-size findings. Simulated performance
scores ranged from 98 to 100. Lighthouse identified the search prompt or
trip total as the largest contentful paint. Use the canvas measurements
above to judge when streets appeared.

Two of the three default DevTools stop recordings ended 4.28 and 4.57
seconds after the last task of at least 50 ms. Lighthouse requires five
seconds and reported `NO_TTI_CPU_IDLE_PERIOD`, leaving performance and
total blocking time unavailable. The third scored 94 with 60 ms of
blocking time. To collect the longer traces, repeat the stop runs with
`pauseAfterFcpMs` raised from 5,250 to 11,000. Keep throttling and
quiet-window settings the same. All three longer recordings and all three
DevTools trip runs scored 94.

Separately, the Long Tasks API recorded tasks in eight fresh Chromium
loads using the Playwright settings above. Each page ran twice at both
530 and 2,000 vehicles, through 500 ms after the second GPS response.
The longest task was 96 ms. These short samples cannot establish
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
| Pilot, control | 69.1 / 83.6 | 36.7 / 50.3 | 192 |
| Pilot, progressive | 36.5 / 50.7 | 49.6 / 50.4 | 32 |
| 2,000 stops, control | 348.9 / 403.8 | 223.9 / 299.7 | 2,000 |
| 2,000 stops, progressive | 33.1 / 34.2 | 33.3 / 34.5 | 32 |

Use a 390 × 844 touch viewport, device scale factor 2 and 4× CPU
throttling. Wait for network idle and fonts. In a fresh context, open
search, set the input to `an` for the pilot or `Station 1` for the large
catalogue, dispatch one input event and close. Time each open and input
from a frame boundary through two `requestAnimationFrame` callbacks.
Use one warmup and eight measured rounds per context, in control, progressive,
progressive, control order. Each row summarizes 16 measurements by nearest
rank; the p95 is the slowest sample at this size.

The two-frame wait gives a floor near 33 ms here. Opening search took
less time on both catalogues. In the pilot the median input time rose
by 12.9 ms, with a similar p95. The larger catalogue showed a gain on
both actions. Further results are available through scrolling or
**Show more**. The [rider tests](../e2e/rider.spec.ts) exercise keyboard
navigation and selection beyond the first batch.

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

The new build repainted once after each gesture. The [browser regression](../e2e/map.spec.ts)
pauses the clock to check both canvas reuse and the settled scale without
depending on machine speed. In a separate Chromium run with the moving demo
fleet at `d2e0e15`, p95 intervals were 16.9 ms at 320 × 568, 16.9 ms at
390 × 844, 16.8 ms at 640 × 360 and 16.9 ms at 1440 × 900. The three smaller
layouts used device scale factor 2. These intervals measure callback cadence;
they cannot tell whether each frame was displayed.
