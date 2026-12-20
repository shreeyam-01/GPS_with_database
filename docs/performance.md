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

## Three runs · 2026-12-20

The three consecutive runs used `ab2c2ed`, Bun `1.5.0+9749a871a`, SQLite
3.54.1, Linux 7.0.0-48-generic x86-64, ext4 and an Intel Core Ultra 7
270K Plus. The machine was shared. The executable was 80,665,552 bytes
(SHA-256 `ec7985d282bac4940270583a1f1e23725f483ef04ae7f5f22b3dee02be03f03c`).

Each run completed **300/300 warmup and 900/900 measured reads**. There
were no missed slots or failures. All 600 vehicles advanced during every
measured window. The simulator's nominal load was 60 GPS reports/s,
in addition to the 60 rider reads/s.

| Run | Startup (ms) | Read p50 (ms) | Read p95 (ms) | Oldest fix (ms) | CPU (% of one core) | End RSS (KiB) | Peak RSS (KiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 153.49 | 2.23 | 3.55 | 11,119 | 4.87 | 58,008 | 64,120 |
| 2 | 149.06 | 2.23 | 2.95 | 11,072 | 4.40 | 56,748 | 62,920 |
| 3 | 149.54 | 2.23 | 3.48 | 11,049 | 4.07 | 57,680 | 63,708 |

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
for the map JSON responses after rendering. Across the 145 stop boards
the median was 175,749 bytes and the maximum 217,824 bytes (one to four
local tiles). Of 24 route views, 13 used only the overview. The largest
route view fetched nine local tiles and needed 296,240 bytes in total.

Fetching every index and tile across the Valley would transfer 723,764
bytes in 62 requests. That is 41.6% smaller than the two original downloads
(1,240,200 bytes) and 1.3% larger than the two encoded files before tiling
(714,753 bytes). A long pan can incur extra round trips, and groups at the
edge of the view may contain roads outside it.

| Response | Body bytes | Delivery |
| --- | ---: | --- |
| `/` | 778 | Identity, HTML only |
| `/assets/index-DnDA68yT.js` | 136,007 | Gzip, initial script |
| `/assets/index-ClV4DVOp.css` | 10,499 | Gzip, initial styles |
| `/api/network` | 11,690 | Gzip, pilot catalogue |
| `/api/live` | 16,458 / 16,465 / 16,542 | Gzip, first 600-vehicle snapshot of each run |
| `/assets/valley-dbe9104300b32828.json` | 104,412 | Gzip, overview and local tile index |
| `/assets/local-313e4cae7f78aa5b.json` | 42,995 | Gzip, local roads at Ratna Park; all 30 tiles total 239,696 |
| `/assets/streets-bbb223d566e6d2e7.json` | 25,025 | Gzip, street labels and detail tile index |
| `/assets/detail-2b7521510161c769.json` | 49,036 | Gzip, detail at Ratna Park; all 30 tiles total 354,631 |
| `/valley.json` | 583,063 | Gzip, original base download |
| `/streets.json` | 657,137 | Gzip, original detail download |
| `/licenses.txt` | 3,636 | Gzip, on demand |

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
through a local proxy, Chromium and Firefox reused the overview and the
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
Alternate which build goes first for each URL. Each comparison below used
eight cold loads per URL per build, 32 navigations in total, without warmups.

The table gives median milliseconds from navigation start. A `MutationObserver`
recorded the first `aside`, the first `.departure` or `.leg-time` and the
first width assigned to the base canvas after `paintBase`. The frame column
allows two more `requestAnimationFrame` callbacks after the timed result.
These are browser events; actual display time can differ.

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
That second timestamp comes from a microtask after the canvas repaint.
The trip needed only the overview. Both pages showed the first timed
result 9.5 ms later in this comparison.

Each load made one initial catalogue, GPS and base map request before
measurement ended. None fetched street detail or briefly reported an
unavailable connection. An earlier HTML preload downloaded the catalogue
twice in WebKit, so the [rider route](../frontend/src/main.tsx) uses a
shared TanStack query for GPS.

### Mobile diagnostics

Lighthouse 13.9.1 used headless Chrome 159 on the same host at 412 × 823,
device scale factor 1.75. Run the two URLs above on loopback three times
each in alternating order, with a fresh browser for each run. Use the
default mobile profile, first with `--throttling-method=simulate`, then
`--throttling-method=devtools`. The latter applies throttling in Chrome.
Its network settings differ from the Playwright measurement above.

| Method and page at `ab2c2ed` | Performance | Largest contentful paint (ms) | Total blocking time (ms) | Layout shift |
| --- | ---: | ---: | ---: | ---: |
| Simulated, stop | 90 | 3,601 | 10 | 0 |
| Simulated, trip | 90 | 3,601 | 46 | 0 |
| DevTools, stop | 92 | 2,954 | 29 | 0 |
| DevTools, trip | 92 | 2,934 | 61 | 0 |
| DevTools, longer trace, stop | 92 | 2,935 | 24 | 0.018 |

Each row gives the median of three runs. All 15 scored 100 for accessibility,
best practices and SEO, with no target-size findings. Simulated performance
scores varied from 89 to 100. All nine directly throttled runs scored 92.
Lighthouse identified the search prompt or trip text as the largest
contentful paint. Use the canvas measurements above to judge when streets
appeared.

For the longer traces, repeat the DevTools stop runs with `pauseAfterFcpMs`
raised from 5,250 to 11,000. Keep throttling and quiet-window settings the
same. This extra check came from `0ce8b98`: all three default DevTools stop
recordings ended 4.42–4.53 seconds after the last task of at least 50 ms.
Lighthouse requires five seconds and reported `NO_TTI_CPU_IDLE_PERIOD`,
leaving performance and total blocking time unavailable. One of the three
longer recordings on that build flagged a partially covered stop button
(accessibility 95). This led to the [moving vehicle check](verification.md#crowded-maps).

Separately, the Long Tasks API recorded tasks in eight fresh Chromium
loads using the Playwright settings above. Each page ran twice at both
530 and 2,000 vehicles, through 500 ms after the second GPS response.
The longest task was 110 ms. These short samples cannot establish
responsiveness on a physical phone.

### Search

The control used `frontend/src/rider/Search.tsx` from `1a592b6` in the
same Vite build as the [progressive list](../frontend/src/rider/Search.tsx).
Both versions received identical captured catalogue and snapshot responses
per case. The pilot had 145 stops and 530 vehicles. The synthetic catalogue
had 20 lines of 100 distinct stops and no vehicles. Its purpose was to
exercise the largest supported stop list.

| Case | Open p50 / p95 (ms) | Enter query p50 / p95 (ms) | Initial stop rows |
| --- | ---: | ---: | ---: |
| Pilot, control | 58.7 / 62.3 | 33.3 / 34.1 | 145 |
| Pilot, progressive | 33.2 / 34.0 | 33.4 / 33.7 | 32 |
| 2,000 stops, control | 354.8 / 466.8 | 116.4 / 137.1 | 2,000 |
| 2,000 stops, progressive | 33.2 / 37.1 | 33.3 / 34.0 | 32 |

Use a 390 × 844 touch viewport, device scale factor 2 and 4× CPU
throttling. Wait for network idle and fonts. In a fresh context, open
search, set the input to `an` for the pilot or `Station 1` for the large
catalogue, dispatch one input event and close. Time each open and input
from a frame boundary through two `requestAnimationFrame` callbacks.
Use one warmup and eight measured rounds per context, in control, progressive,
progressive, control order. Each row summarizes 16 measurements by nearest
rank; the p95 is the slowest sample at this size.

The two-frame wait gives a floor near 33 ms here. The main gain is in
opening a large list. Further results are available through scrolling or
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
fleet at `ab2c2ed`, p95 intervals were 16.9 ms at 320 × 568, 16.8 ms at
390 × 844, 16.9 ms at 640 × 360 and 16.8 ms at 1440 × 900. The three smaller
layouts used device scale factor 2. These intervals measure callback cadence;
they cannot tell whether each frame was displayed.
