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

The three consecutive runs used `a7635d1`, Bun `1.5.0+9749a871a`, SQLite
3.54.1, Linux 7.0.0-48-generic x86-64, ext4 and an Intel Core Ultra 7
270K Plus. The machine was shared. The Linux executable was 80,845,776 bytes
(SHA-256 `f0413f8f6a10e9303b0a7d15b24cbee611231e77d29c7247542a4b050f89597f`).

Each run completed **300/300 warmup and 900/900 measured reads**. There
were no missed slots or failures. All 600 vehicles advanced during every
measured window. The simulator's nominal load was 60 GPS reports/s,
in addition to the 60 rider reads/s.

| Run | Startup (ms) | Read p50 (ms) | Read p95 (ms) | Oldest fix (ms) | CPU (% of one core) | End RSS (KiB) | Peak RSS (KiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 163.21 | 2.18 | 3.63 | 11,077 | 4.73 | 59,964 | 66,828 |
| 2 | 161.98 | 1.80 | 2.96 | 11,088 | 4.07 | 59,204 | 65,676 |
| 3 | 148.59 | 1.84 | 3.08 | 11,107 | 4.07 | 59,444 | 66,232 |

These short loopback samples cannot establish maximum throughput, concurrent
rider capacity, long-run memory use or cellular network latency.

### Ten minutes of live ingestion

In a separate [HTTPS rehearsal](verification.md#ingestion-recovery-and-private-delivery)
at `a7635d1`, the compiled server ran in live mode behind a local Caddy
proxy. An external test client registered 530 synthetic devices and sent
50 groups every ten seconds for 60 cycles. The client used up to 12
connections for reports. Times run from sending the request through receiving
the body, before decompression. They include the first readings and the
restart and restore checks. There was no warmup.

| Request | Count | p50 (ms) | p95 (ms) | Maximum (ms) |
| --- | ---: | ---: | ---: | ---: |
| GPS report | 33,390 | 1.70 | 5.21 | 38.96 |
| Public snapshot | 605 | 1.60 | 3.75 | 9.99 |

With ten-second sampling during the drive, server RSS ranged from
58,844 to 88,164 KiB and ended at 66,340 KiB. The SQLite database grew
from 356,352 to 372,736 bytes. The write-ahead log occupied 4,136,512
bytes at every sample. Other browser and emulator checks ran on the
same Linux host during this trial.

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
| `/assets/queries-xvUmsaCH.js` | 7,955 | Gzip, initial data requests and query cache |
| `/assets/app-B2v6JOWn.js` | 143,261 | Gzip, initial interface |
| `/assets/app-DEkkcLdS.css` | 12,994 | Gzip, initial styles |
| `/api/network` | 25,427 | Gzip, pilot catalogue |
| `/api/live` | 16,526 / 16,508 / 16,600 | Gzip, first 600-vehicle snapshot of each run |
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

At `a7635d1`, eight fresh loads per page on the 150 ms profile gave these
medians. All 16 loads made one initial request each for the session, catalogue,
GPS and overview. The stop board also fetched one local tile.

| Page | First timed result (ms) | Two frames later (ms) | Overview (ms) | Local roads (ms) |
| --- | ---: | ---: | ---: | ---: |
| Stop | 1,511 | 1,632 | 2,485 | 3,082 |
| Trip | 1,511 | 1,612 | 2,494.5 | — |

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

| Method and page at `a7635d1` | Performance | Largest contentful paint (ms) | Total blocking time (ms) | Layout shift |
| --- | ---: | ---: | ---: | ---: |
| Simulated, stop | 100 | 750 | 57 | 0 |
| Simulated, trip | 99 | 751 | 108 | 0 |
| DevTools, stop | Unavailable | 2,488 | Unavailable | 0.015 |
| DevTools, trip | 94 | 2,480 | 49 | 0 |
| DevTools, longer trace, stop | 94 | 2,486 | 13 | 0 |

Each row gives the median of three runs. All 15 scored 100 for accessibility,
best practices and SEO, with no target-size findings. Simulated performance
scores ranged from 96 to 100. Lighthouse identified the search prompt or
trip total as the largest contentful paint. Use the canvas measurements
above to judge when streets appeared.

All three default DevTools stop recordings ended about 4.27–4.28 seconds
after the last task of at least 50 ms. Lighthouse requires five seconds
and reported `NO_TTI_CPU_IDLE_PERIOD`, leaving performance and total
blocking time unavailable. To collect the longer traces, repeat the stop
runs with `pauseAfterFcpMs` raised from 5,250 to 11,000. Keep throttling and
quiet-window settings the same. All three longer recordings and all three
DevTools trip runs scored 94.

Separately, the Long Tasks API recorded tasks in eight fresh Chromium
loads using the Playwright settings above. Each page ran twice at both
530 and 2,000 vehicles, through 500 ms after the second GPS response.
The longest task was 99 ms. These short samples cannot establish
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
| Pilot, control | 69.4 / 83.6 | 38.4 / 50.5 | 192 |
| Pilot, progressive | 49.9 / 52.7 | 33.8 / 50.5 | 32 |
| 2,000 stops, control | 363.7 / 423.1 | 235.2 / 323.6 | 2,000 |
| 2,000 stops, progressive | 34.5 / 43.4 | 33.4 / 35.3 | 32 |

Use a 390 × 844 touch viewport, device scale factor 2 and 4× CPU
throttling. Wait for network idle and fonts. In a fresh context, open
search, set the input to `an` for the pilot or `Station 1` for the large
catalogue, dispatch one input event and close. Time each open and input
from a frame boundary through two `requestAnimationFrame` callbacks.
Use one warmup and eight measured rounds per context, in control, progressive,
progressive, control order. Each row summarizes 16 measurements by nearest
rank; the p95 is the slowest sample at this size.

The two-frame wait gives a floor near 33 ms here. Opening search took
less time on both catalogues at `a7635d1`. In the pilot the p50 input
time fell by 4.6 ms, with the same p95. An earlier comparison at `71eb3de`
found a 10.9 ms increase for the same action, so the small pilot shows
no consistent typing advantage. On the larger catalogue, both opening
and entering a query took less time. Scrolling or choosing **Show more**
reveals the remaining results. The [rider tests](../e2e/rider.spec.ts)
exercise keyboard navigation and selection beyond the first batch.

### Visiting every stop in one tab

At `a7635d1`, open Ratna Park in a fresh headless browser with a 320 × 568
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

| Browser | GPS reads | Start | 48 | 96 | 144 | 192 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium | 43 | 239 | 267 | 281 | 296 | 383 |
| Firefox | 43 | 468 | 593 | 572 | 610 | 811 |
| WebKit | 43 | 247 | 545 | 559 | 565 | 631 |

In a second run with motion enabled, visit all 192 stops three times
without reloading. Each browser made 129 GPS requests, fetched the same
21 map files once each and returned the expected lists on all 576 visits.
These are the PSS readings in MiB after each pass and the highest reading
when sampling every 12 stops:

| Browser | Start | 192 | 384 | 576 | Sampled peak |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium | 131 | 317 | 434 | 436 | 437 |
| Firefox | 344 | 871 | 687 | 793 | 871 |
| WebKit | 235 | 575 | 612 | 643 | 704 |

The three engines ran concurrently on a shared host. In separate WebKit
runs, loading a new document for each of 24 stops ended at 991 MiB with
the normal clock, 1,943 MiB with Playwright's `setFixedTime` and 2,195 MiB
with both a fixed clock and a replayed feed. A longer run with the normal
clock reached 1,495 MiB after 72 full navigations. In an earlier trial,
two concurrent fixed-clock checks were stopped under memory pressure.
The [full list checks](verification.md#finding-a-ride-without-a-route-code)
then ran in sequence, renewing the WebKit context every 15 loads. These
samples cannot establish a memory limit for a phone or exclude growth
in longer sessions.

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
fleet at `a7635d1`, p95 intervals were 16.9 ms at 320 × 568, 16.8 ms at
390 × 844, 16.9 ms at 640 × 360 and 16.9 ms at 1440 × 900. The three smaller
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
