# Aayo performance

[Project home](../README.md) · [All 28 charts](benchmarks/README.md#chart-index) ·
[One-proxy data](benchmarks/single-proxy.csv) · [Earlier trials](benchmarks/trials.csv) · [Independent connections](benchmarks/connections.csv) ·
[Repeat the measurements](#repeat-the-measurements)

With 2,000 vehicles, a smaller feed cut the median refresh request from
**367 to 179 ms** on an emulated phone. At 24,000 reads/s, changing the
rider HTTPS proxy reduced combined CPU use from **2.52 to 1.03 cores**.
Two other limits showed up as we added riders: the test client's queue
filled during short stalls, and new visitors needed much more bandwidth
than returning riders.

The [highest repeated local rate](benchmarks/nginx.md#sustained-rider-rates)
was **34,000 rider reads/s plus 30 GPS reports/s** in four one-minute
runs with a single nginx service and two with Caddy handling GPS.
A [later comparison](#bun-toolchain-recheck) found missed reads at this
rate on both builds.
A different test saturated a 500 Mbit/s link at just **4,000 scheduled
reads/s**. That test included a fleet edit
and 80 new visitors per second downloading the site.

| Question | Evidence |
| --- | --- |
| What did the rider see? | [Map, search and trip planning](#what-changed-for-a-rider) · [Browser methodology](#browser-measurements) |
| What did we optimize, and by how much? | [Feed size](#a-full-fleet-then-changes) · [GPS writes](#gps-ingestion-and-sqlite) · [HTTPS and connection reuse](#https-and-connection-reuse) |
| How far did each test go? | [Rider and device counts, CPU, RAM and latency](#measured-load) · [Failures](#where-the-tests-stopped) |
| How many riders should a host be tested with? | [Bandwidth and recovery](#bandwidth-and-recovery) · [Hosting assumptions and cost](capacity.md#hosting-assumptions) |
| How can I check the results? | [Step-by-step experiment log](benchmarks/iterations.md) · [Definitions of the CSV columns](benchmarks/iterations.md#how-to-read-the-evidence) · [Historical results](#earlier-measurements) |

## Measured load

**26–27 December 2026.** The [four-core experiments](capacity.md#reproduce-the-experiment)
used Linux x64, a Core Ultra 7 270K Plus, local NVMe storage, ext4, Bun
1.5.0 AOT and SQLite in WAL mode. A single control group limited the
server, database, file cache, proxies and load generators together to
**four CPU equivalents, 8 GiB RAM and zero swap**. The server ran in live
mode with synthetic reports. The [published changes](https://github.com/shreeyam-01/GPS_with_database/compare/f9052ef...6eac04d)
include both application changes and improvements to the test tools.

In the tests below, each visible map polls every five seconds. Each tracker
reports every ten. **Riders ÷ 5 = scheduled reads/s; trackers ÷ 10 = reports/s.**
In these trials a rider is a polling schedule. Typing, panning and planning
run on the device. The drivers use shared connections. The [separate socket
experiment](#one-connection-per-device) measures a different cost.

### Grow the populations

Start with ten riders and ten trackers. Increase both, then hold one
population fixed. In the table, **p95** is the time within which 95% of
completed requests finished. CPU is the group's average during timing;
peak RAM includes startup. Each row completed every scheduled operation.
Durations exclude setup and the first five seconds of full fleet downloads.

| Riders / GPS | Reads / fixes per second | GET / GPS p95 (ms) | CPU cores | Peak MiB | Duration |
| --- | ---: | ---: | ---: | ---: | --- |
| 10 / 10 | 2 / 1 | 2.39 / 4.35 | 0.015 | 130 | 20 s |
| 100 / 100 | 20 / 10 | 2.38 / 3.31 | 0.053 | 130 | 20 s |
| 1,000 / 1,000 | 200 / 100 | 1.89 / 2.09 | 0.28 | 203 | 20 s |
| 1,000 / 2,000 | 200 / 200 | 1.64 / 1.59 | 0.31 | 315 | 20 s |
| 1,000 / 5,000 | 200 / 500 | 1.48 / 1.23 | 0.43 | 641 | 20 s |
| 1,000 / 10,000 | 200 / 1,000 | 1.68 / 1.19 | 0.57 | 1,188 | 20 s |
| 20,000 / 2,000 | 4,000 / 200 | 0.86 / 0.94 | 0.60 | 383 | 60 s |
| 120,000 / 300 | 24,000 / 30 | 0.55–0.58 / 1.07–1.19 | 0.95–0.98 | 248–257 | 60 s × 2 |
| 160,000 / 300 | 32,000 / 30 | 0.64–0.68 / 1.26–1.33 | 1.25–1.28 | 285–305 | 60 s × 2 |
| 200,000 / 300 | 40,000 / 30 | 0.75 / 1.31 | 1.49 | 245 | 20 s |

These rows use nginx for rider HTTPS and a gateway with one moving gRPC
stream per tracker through Caddy. The last three rows limit the generator
to 64 active HTTP requests. To find the rows in [trials.csv](benchmarks/trials.csv),
look for `both`, `stress`, `citymin20000`, `pool64a120000`, `pool64b120000`,
`fixedSmallLong` and `fixedSmall200000`. The [50,000-device writer test](#gps-ingestion-and-sqlite)
uses a different transport.

At 160,000 riders, each minute delivered **1,920,000 updates and 1,800
acknowledgements**. Both runs matched all 300 final capture times in SQLite.
The mean rate for response bodies was 744–745 Mbit/s during timing and
1,835–1,843 Mbit/s at startup. This excludes headers and packet overhead.
The [CPU breakdown](capacity.md#what-ran-inside-the-8-gib-limit) separates
the application, proxies and generator.

With [one nginx service and fewer allocations in the generator](benchmarks/nginx.md#sustained-rider-rates),
each of four 170,000-rider minutes delivered **2,040,000 updates and 1,800
receipts**. That is 6.25% more reads at the same GPS rate. The application
binary stayed the same. Each run used 64 rider sockets, 1.22–1.36 cores
and 220–253 MiB peak. GET p95 was 0.60–0.70 ms, GPS p95 1.17–1.45 ms.
Startup bodies alone required 1.94–1.96 Gbit/s.
The split setup passed twice at the same rate with the revised generator.
The higher measured rate cannot be credited to the proxy change alone.

![Four minutes completed at 170,000 rider schedules with one nginx service and shared timers. The second 180,000-rider minute missed 12 reads.](benchmarks/minutes.svg)

With [2,000 moving trackers](benchmarks/nginx.md#with-2000-moving-trackers)
and 40,000 rider schedules, two minutes each delivered **480,000 reads and
12,000 GPS receipts**. Each used 0.76–0.79 cores, 314–322 MiB peak and
64 shared rider connections. Even steady updates needed about 1.06 Gbit/s.

### One connection per device

In a [separate experiment](benchmarks/iterations.md#one-connection-per-rider-and-tracker),
every rider kept an HTTP/2 connection and every tracker its own authenticated
TLS connection. Riders arrived over 15 seconds and then received three
more updates. The trackers sent fresh timestamps at fixed positions.

| Riders / trackers | GPS proxy | Update p95 | Highest GPS p95 | Peak MiB |
| --- | --- | ---: | ---: | ---: |
| 10,000 / 300 | Caddy | 0.790 ms | 1.782 ms | 1,375 |
| 10,000 / 300 | nginx | 0.636 ms | 1.349 ms | 1,434 |
| 10,000 / 300, repeat | nginx | 0.651 ms | 1.151 ms | 1,360 |
| 10,000 / 300, repeat | Caddy | 0.788 ms | 1.510 ms | 1,450 |
| 6,000 / 2,000 | Caddy | 1.055 ms | 1.472 ms | 1,349 |
| 6,000 / 2,000 | nginx | 0.934 ms | 1.151 ms | 1,271 |

The [one-proxy comparison](benchmarks/nginx.md#individual-connections)
also recorded a 139 ms update at 10,000 riders. In the reverse-order
repeat the longest update took 7 ms with nginx and 86 ms with Caddy.
All scheduled reads completed. Low p95 latency can hide individual pauses.

The higher memory figures include both client processes. These runs used
gzip, no guest asset downloads and no bandwidth cap. Anonymous riders
need no account. The server has a separate limit of [4,096 signed-in
sessions](capacity.md#what-writes-to-sqlite), including operators.

## What changed for a rider

We measured the operations separately so that a faster search function
would not be mistaken for a faster screen update.

| Operation | Before → after | What changed |
| --- | ---: | --- |
| [Open search](#search), 2,000 synthetic stops | 399 → 38 ms | Show 32 results initially and load more on demand. |
| [Rank a vehicle ID](benchmarks/iterations.md#rider-search), 2,000 vehicles | 3.183 → 0.694 ms | Reuse normalized names and IDs across the characters of `demo-०००१`. Node.js 24, 30 paired trials. |
| [Later keystrokes](benchmarks/iterations.md#rider-search), 2,000 vehicles | 5.35 → 4.60 ms | Measure synchronous work in throttled Chromium. A new fleet rebuilds the search keys. |
| [Build the Ratna Park board](#visible-map-updates), 2,000 vehicles | 1,262 → 243 µs | Forecast only lines serving that stop. The trip planner still has all lines. |
| [Plan a timed trip](#route-search), 210 stops | 0.393 → 0.206 ms | Skip continuations that cannot improve an already complete trip. |
| [Draw local roads](#cold-rider-map), 306 senders | 2,616 → 1,902 ms | Start geography earlier and negotiate Brotli. Five cold loads per build and size. |
| [Refresh the live feed](capacity.md#refreshing-a-visible-map), 300 vehicles | 149 → 119 ms | Send changed positions and traffic. |
| Same refresh, 2,000 vehicles | 367 → 179 ms | About 47.8 kB less per update on the emulated link. |

For the refresh comparison, Chromium used a 390 × 844 touch viewport,
4× CPU slowdown, 100 ms network latency and 250 kB/s down. Measure the
median duration of the three GETs after the first fleet. Both repeat
runs gave the same medians. A GET duration excludes the wait for the
next GPS report, the polling interval and time to paint.

![The median refresh GET fell by 30 ms with 300 vehicles and 188 ms with 2,000 vehicles.](benchmarks/phone.svg)

**What stayed the same?** Both search implementations returned the same
vehicle IDs in the same order after every character. No search text went
to the server. In the six-pair browser test with 2,000 vehicles, the first
key took **13.7 → 14.5 ms** and the second animation callback stayed near
33 ms. The [reference journeys](verification.md#local-checks--26-december-2026)
cover 43,472 ordered pilot pairs and 43,890 practice pairs. They check the
model against known schedules. Real arrival accuracy needs field observations.

## A full fleet, then changes

At startup the browser needs the whole fleet for searches and transfers.
Grouping repeated fields into columns reduces this cost. Returning riders
can provide the previous cursor and receive only changed positions and
road speeds. Mean compressed response sizes in bytes, after five simulated
minutes of traffic and over the next 60 frames:

| GPS devices | Original full | Compact full | Immediate update | Update after background compression |
| ---: | ---: | ---: | ---: | ---: |
| 300 | 12,514 | 9,203 | 3,191 | 2,908 |
| 2,000 | 65,131 | 46,968 | 17,131 | 15,772 |

The first three sizes use [Brotli quality 5](capacity.md#a-smaller-full-fleet).
At 2,000 devices the compact fleet cuts the initial body by 27.9%.
Subsequent updates save 73.7% immediately and 75.8% after background
compression, relative to sending the original full fleet each time.

1. **Group similar values.** Send differences from the last confirmed
   position in columns. With 2,000 trackers the first incremental format
   used 27,529 bytes with gzip. [Changing the layout](capacity.md#lossless-feed-experiments)
   brought it to 18,419 bytes. A binary prototype cost more bytes than
   JSON columns in a separate comparison.
2. **Send just the road sections that changed.** Preserve zero speed
   and explicitly remove expired speeds. The next replay averaged 17,585
   bytes with gzip level 4. Dropping traffic data would change predictions.
3. **Share compression work.** A new reader gets an immediate response.
   On the eighth Brotli read, [background compression](benchmarks/iterations.md#shared-compression)
   tries quality 11, at most two jobs at once and 256 KiB per input. Keep
   the result only if smaller. At 120,000 riders, comparing encodings of
   the same responses showed **109,110,690 fewer body bytes** over 20 seconds.

The [replay](capacity.md#compression-and-traffic-detail) checked all 242
reconstructed snapshots against complete fleets, including coordinates,
headings, timestamps and traffic. A server frame can be shared for one
second, with at most eight previous bases retained for eight seconds.
A restart, reassignment or expired base requires a full read. A single
[rename on the same route](benchmarks/iterations.md#when-a-vehicle-changes-its-name)
can travel with movement updates when the reader sends `Aayo-Delta: names-v1`.
In six trials, 59,780 returning riders applied that change and 1,220 new
guests received the whole fleet in the first cycle. The [live endpoint](architecture.md#caching-and-drawing)
still sends `no-store`.

## GPS ingestion and SQLite

**Separate the radio from the database.** Reusing a connection helped
when a tracker sent a fix every ten seconds. With 2,000 separate mTLS
connections, the [Go client](capacity.md#flow-control-on-a-dedicated-tracker)
exchanged 345 bytes per fix and reply with HTTP/2 JSON, 233 with default
gRPC streaming and 142 with a fixed receive window through Caddy. On
individual streams nginx sent 35 more bytes per reply, adding about 9 MB
per tracker over 30 days of continuous reporting. The tuned stream used
more client memory than JSON. In the [matched sender test](capacity.md#bun-and-go-gps-senders),
longer IDs brought both Bun and tuned Go to 144 bytes. Both used the same
Bun server. With 40 ms of delay each way, fresh connections favored JSON:
168 ms versus 250 ms streaming at p95. Test the modem's reconnect behavior
before choosing a protocol.

**Reduce pauses in the writer.** Each accepted fix updates a latest-position
row. Up to 64 queued reports can share a transaction; each keeps its own
checks and savepoint. Acknowledgements follow commit. For new databases,
[batching and 1 KiB pages](#sqlite-writes) reduced bytes passed to write
calls from 98.23 to 24.67 MB for 12,000 reports. Existing files keep their
page size. Smaller pages cost more on some reads. WAL with `synchronous=NORMAL`
can lose recent commits on power failure.

At large fleet sizes the synchronous full query was holding up new fixes.
The next frame now rereads [changed rows after commit](benchmarks/iterations.md#the-gps-writer-and-the-map).
All 155 frame comparisons matched the full ordered query. The table uses a
separate 20-second **loopback HTTP** comparison with 1,000 riders, staggered
authenticated JSON reports and gzip. It excludes proxy and per-stream costs.

| GPS devices | Fixes/s | Read p95 (ms) | GPS p95 (ms) | Peak pending jobs | Peak MiB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 | 1,000 | 0.55 → 0.72 | 0.51 → 0.75 | 26 → 23 | 207 → 201 |
| 40,000 | 4,000 | 19.89 → 5.50 | 21.08 → 8.15 | 311 → 167 | 689 → 610 |
| 50,000 | 5,000 | 41.51 → 9.22 | 39.72 → 14.38 | 457 → 249 | 878 → 747 |

At 10,000 the p95s rose even as GPS p99 fell from 13.91 to 7.55 ms.
At 50,000, GPS p99 fell from 75.13 to 37.00 ms. Both builds acknowledged
all 100,000 reports and delivered 4,000 reads. Every device's final timestamp
matched SQLite. This checks receipt counts and final state; it does not
independently prove every intermediate state. A single initial fleet could
still cost a phone [1.09 MB compressed](capacity.md#retest-with-compact-full-fleets).

## HTTPS and connection reuse

Keep 120,000 rider schedules, 300 moving trackers, the server and the
database setup fixed. Use the same 96-request generator limit. Change the
rider HTTPS endpoint; Caddy continues to authenticate managed GPS streams.
Each [20-second comparison](benchmarks/iterations.md#what-if-bun-terminates-tls)
delivered 480,000 reads and 600 GPS receipts.

| Rider endpoint | Serving cores | Group cores | Read p95 | GPS p95 | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Caddy | 2.06 | 2.52 | 1.90 ms | 1.95 ms | 255 |
| nginx | 0.61 | 1.03 | 0.70 ms | 1.44 ms | 211 |
| Bun TLS | 0.32 | 0.72 | 0.50 ms | 1.51 ms | 212 |

For a busy standalone service, [one nginx service](deployment.md#nginx-for-both-sites)
keeps HTTP/2, request limits, certificate reloads and filtered rider logs.
The direct TLS control was fastest but omits parts of that setup. Caddy
can serve both sites where automatic certificate issuance is a priority.
The [follow-up trials](benchmarks/nginx.md) kept riders on nginx and
changed the GPS proxy, including mutual TLS and native gRPC.
At 20,000 rider schedules and 2,000 moving trackers, nginx alone used
**0.52 cores and 300 MiB peak** compared with **0.62 cores and 379 MiB**
for the split setup. Both delivered all 240,000 reads and 12,000 receipts
in one minute. At 10,000 streams, group memory fell by 29–33% in
two pairs. GPS p99 rose from 7.91 to 8.48 ms in the first comparison
and fell from 8.74 to 8.50 ms in the second. The [Bun and Go handler test](benchmarks/nginx.md#bun-and-go-serving-the-same-bytes)
isolated the cost of serving a previously encoded response. At 12,000
reads/s Bun used 61–64% less handler CPU and Go saved 9–12 MiB of
resident memory. The test excluded database work and GPS.

One more change was entirely in the **generator**. Bun 1.5.0 keeps 64
idle connections in this pool. At 160,000 riders, reducing concurrent
requests from 96 to 64 cut [connections opened](benchmarks/iterations.md#did-tls-connections-get-reused)
from 2,169 to 64 and the slowest timed GET from 38.60 to 9.36 ms. Group
CPU rose from 1.22 to 1.24 cores. Both short tests passed, so they cannot
establish the cause of earlier misses.

## Where the tests stopped

Of [115 timed trials](benchmarks/trials.csv) in the second round, **106
passed**. Together the passes delivered 31,690,200 timed reads, 539,820
GPS receipts, 5,482,550 initial fleets and 290,064 additional guest
requests. These totals exclude partial results, independent socket tests
and the earlier studies below.

**Nine failed with zero HTTP errors.** All reached the limit of 512 pending
jobs. A missed slot means the client could not issue the scheduled work.
Response latency alone would hide all 188 misses.

| Workload | Timed trials that missed work | Misses |
| --- | --- | ---: |
| 120,000 / 300, nginx | `alloc120000`, `cold120000`, `ngmin120000` | 63 |
| 160,000 or 180,000 / 300, nginx | `premin160000`, `packed180000` | 42 |
| 200,000 / 300, nginx or direct TLS | `edge200000`, `native200000` | 41 |
| 20,000 / 300, full refresh at 500 Mbit/s | `over20000`, `realbypass20000` | 42 |

One nginx minute failed only 232 ms into timing. Another had a 0.74 ms
read p95 yet missed 21 slots. At 40,000 reads/s it takes just 12.8 ms
to fill an empty 512-job queue. The best 20-second run used **509 slots**.
That left three free, so we stopped increasing demand in this round.

The [next 49 trials](benchmarks/single-proxy.csv) included 46 passes
with 25,924,880 timed reads and 181,640 GPS receipts. The [three failed
minutes](benchmarks/nginx.md#experiments-that-did-not-justify-a-change)
missed another 54 slots with zero HTTP errors. At 36,000 reads/s with
the revised generator, one minute passed and the next missed 12 reads.
We kept the same queue and timing limits.

**Experiments we set aside:**

- [Yielding the event loop](benchmarks/iterations.md#the-generator-queue)
  after bursts still lost eleven slots in the 180,000-rider warmup. It
  never reached timing, so it has no CSV row.
- [Continuous compressed SSE](capacity.md#polling-versus-a-persistent-stream)
  saved bytes on a stable connection. Restarting with a full fleet every
  minute used more bytes than warm Brotli polling in the replay.
- [Forcing the SQL join order](#sqlite-writes) helped sparse fleets but
  slowed a fully reporting 2,000-device fleet. We kept SQLite's default.
- A [25 ms cache lock timeout](benchmarks/iterations.md#waiting-for-a-cache-fill)
  cut the slowest local guest download from 503–505 to 30–33 ms. The p95
  showed no consistent gain. Slower upstreams could receive duplicate
  requests, so this remains an experiment.

## Bandwidth and recovery

**Measured on a simulated 500 Mbit/s link.** With 15,000 riders and 300 GPS
devices, 60 new guests arrived per second. Each fetched eleven extra files.
A second nginx instance outside the limited link cached only the seven
immutable assets. All runs started with an empty cache or bypassed it.

| First five seconds after an edit | Origin Mbit/s | Reduction vs bypass |
| --- | ---: | ---: |
| Bypass cache, refresh every fleet | 456.14 | — |
| Cache immutable files, refresh every fleet | 214.41 | 53.0% |
| Cache immutable files and send a same-route rename as an update | 101.93 | 77.7% |

Seven fills served 1,200 guests requesting identical assets. That gave
99.92% hits by immutable bytes. A cache on the origin machine would still
send the files over its internet link. The [cache experiment](benchmarks/iterations.md#an-empty-nginx-cache)
used a separate local process to simulate the location of an external
cache. No production CDN was measured. Keep live and private responses
out of shared caches.

At **20,000 riders**, bypassing the cache filled the link at 499.55 Mbit/s.
The test stopped after 3.68 seconds and 21 missed slots. Both cached runs
finished all 80,000 reads, 600 GPS receipts and 1,600 guest downloads.
The first five seconds used **284.24 Mbit/s** for a full refresh and
**136.87 Mbit/s** for a rename.

![On the limited link, an uncached full refresh at 20,000 riders saturated the origin. With caching the first five seconds used 284.24 Mbit/s.](benchmarks/edge.svg)

**Modeled targets for a host trial.** Allow for a full refresh after a
restart, immediate Brotli, 2% new guests, HTTP/2 overhead, 5,000 additional
bytes per arrival and a 6% packet allowance. Reserve 30% of the sustained
link. The [model](../tools/benchmarks/bandwidth.ts) uses mature traffic
history. Its estimates differ from the short runs on fresh databases.

| Link | Immutable bytes served elsewhere | Riders / GPS | Warm Mbit/s | Full refresh Mbit/s | Budget Mbit/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| 500 Mbit/s | 0% | 10,000 / 300 | 228.22 | 328.15 | 350 |
| 500 Mbit/s | 0% | 3,000 / 2,000 | 142.33 | 291.10 | 350 |
| 500 Mbit/s | 90% | 18,000 / 300 | 151.45 | 331.31 | 350 |
| 500 Mbit/s | 90% | 4,000 / 2,000 | 132.07 | 330.44 | 350 |
| 1 Gbit/s | 0% | 20,000 / 300 | 456.41 | 656.26 | 700 |
| 1 Gbit/s | 0% | 6,000 / 2,000 | 284.46 | 582.00 | 700 |

For example, 18,000 riders generate 3,600 polls/s, including 72 new
guests/s. At 90% cache hits the full refresh leaves **18.69 Mbit/s** in
the budget. Just [one offline map download per second](capacity.md#saving-the-map-offline)
can exceed that margin. At 20,000 riders with the same fleet and link the
model requires **95.7%** hits.

The first [host comparison](capacity.md#hosting-assumptions) to try is a
four-vCPU, 8 GiB Linux instance such as `c7i.xlarge` with encrypted gp3
storage. Those vCPUs share two physical cores. The local quota cannot
predict that machine's throughput or storage latency. Check cold releases,
reconnects, disk sync latency, carrier conditions and actual cache hits on
the [intended host](capacity.md#checks-on-the-intended-host) before increasing
demand. No cloud host or CDN was provisioned for these tests.

## Bun toolchain recheck

**29 December 2026.** [All 49 runs](benchmarks/bun-tools.csv) include
35 comparison trials and 14 release trials. Five failed. The comparison
uses `ebe627f`, the previous release, and `native`, the Bun tooling
candidate measured before the last account and phone validation edits.
Both used Bun 1.5.0 AOT and one nginx process with 64 rider connections,
the same local database setup, moving GPS streams, a five-second warmup
and the [same total resource limits](capacity.md#reproduce-the-experiment).
The runs were sequential on a shared machine. They show variability;
they do not isolate a speed change caused by the toolchain.

Each build passed nine 20-second ramp steps. We raised both populations
together through 10, 100 and 1,000. We also varied just the riders with
300 GPS devices, then just the trackers with 1,000 riders. At 1,000 of
each the candidate completed 4,000 polls and 2,000 reports per run. The
joint ramp used 18.96% of one core on average and peaked at 162 MiB.

| Riders / GPS | Duration | Group CPU, previous → candidate | Peak MiB, previous → candidate | Candidate GET / GPS p95, ms |
| --- | ---: | ---: | ---: | ---: |
| 20,000 / 2,000 | 20 s | 68.93% → 71.69% | 287 → 302 | 2.49 / 2.70 |
| 120,000 / 300 | 20 s | 124.65% → 104.44% | 165 → 182 | 0.63 / 1.30 |
| 40,000 / 2,000 | 20 s | 99.42% → 81.23% | 299 → 312 | 0.70 / 0.86 |
| 40,000 / 2,000 | 60 s | 102.13% → 83.76% | 327 → 333 | 0.71 / 0.90 |
| 40,000 / 2,000 | 60 s | 91.87% → 82.47% | 327 → 315 | 0.70 / 0.87 |

Each full minute in the table completed 480,000 reads and 12,000 receipts.
All 2,000 capture times matched SQLite. At **170,000 / 300**, three short
runs delivered 680,000 reads apiece. The previous build also stopped
10.503 s into a short run and 26.896 s into a minute. The candidate stopped
40.961 s and 12.157 s into its minutes. Every stopped run hit 512 pending
jobs and missed 21 slots, with zero HTTP errors and zero CPU throttles.
The 100 ms dispatch deadline and queue limit stayed in force. Keep the
[earlier six passing minutes](benchmarks/nginx.md#sustained-rider-rates)
as historical evidence. Use [link budgets](#bandwidth-and-recovery)
and fresh trials on the actual host for deployment.

**Release check.** [`ada2619`](https://github.com/shreeyam-01/GPS_with_database/commit/ada261992e1debb9fb19f8627e30f42332cac05a)
passed all nine small steps and the 40,000-rider / 2,000-tracker control.
In the first minute the queue reached 512 and the client missed six
reads. We stopped that sequence, repeated the 20-second control and ran
two more minutes. Each minute delivered 12,000 GPS receipts, with all
2,000 final capture times matching SQLite, no HTTP errors and no CPU
throttling. Even the successful runs required about 1.07 Gbit/s for
steady response bodies alone.

| Minute | Completed / scheduled reads | GET / GPS p95, ms | Group CPU | Peak MiB | Peak pending |
| --- | ---: | ---: | ---: | ---: | ---: |
| First, failed | 479,994 / 480,000 | 1.01 / 1.58 | 92.11% | 338 | 512 |
| Repeat 1 | 480,000 / 480,000 | 1.59 / 1.95 | 115.31% | 328 | 217 |
| Repeat 2 | 480,000 / 480,000 | 0.85 / 1.22 | 92.69% | 334 | 128 |

To repeat, use the first three steps of `single`, `shared` and `fleet`
below with `AAYO_NGINX_POOL=64`. The paired rows use `single` step 5,
`shared` step 5 and the last three commands in `sustained --list`. Run
those three as a separate sequence if the preceding workload failed.
Use the first three `sustained` commands for 170,000 / 300. Start each
sequence with its 20-second control and stop at the first failed step.

## Repeat the measurements

Check the published figures and vary the link assumptions using only
Bun 1.5.0. These commands start no server:

```sh
bun tools/benchmarks/charts.ts --check
bun tools/benchmarks/bandwidth.ts 18000 300 500 --hits 90
bun tools/benchmarks/run.ts single --list
bun tools/benchmarks/run.ts shared --list
bun tools/benchmarks/run.ts fleet --list
bun tools/benchmarks/run.ts dense --list
bun tools/benchmarks/run.ts sustained --list
```

For a new run, start in the repository root with Bun 1.5.0 and Node.js 24.
The guarded capacity and replay commands require Linux, cgroup v2, systemd
user services and **more than 12 GiB available on the host**. The job
itself is capped at 8 GiB. The `single` series requires OpenSSL and nginx
with HTTP/2 and gRPC. The earlier `together` series also requires Caddy.

```sh
bun install --frozen-lockfile
bun run build:all
node tools/benchmarks/search.mjs
bun run capacity:replay --refresh
bun run capacity 10 0
AAYO_NGINX_POOL=64 bun tools/benchmarks/run.ts single --steps 1
```

`10 0` measures an empty feed. The series starts at 10 riders and 10 GPS
devices. Expect 10 initial fleets, then 40 reads and 20 receipts over 20
seconds. Run one job at a time. The [driver](../tools/benchmarks/run.ts)
checks the resource limits, expected counts, latencies and final database.
Inspect the logs and `passed.csv` under `.artifacts/benchmarks/` before
proceeding. No command targets an existing server.

Use [the series list](benchmarks/iterations.md#how-to-read-the-evidence)
for the next steps, [the one-proxy instructions](benchmarks/nginx.md#repeat-on-loopback)
for the shared timers, [the full setup](capacity.md#reproduce-the-experiment)
for TLS, faults and storage, or [the browser comparison](benchmarks/iterations.md#rider-search)
for keystrokes. Different machines, builds and capture times change
timings. Reproducing the published charts checks the recorded data;
repeating the workloads produces new observations.

## Earlier measurements

The remaining sections preserve earlier builds, smaller CPU and memory
budgets, browser diagnostics and the original benchmarks. Each section
names its workload. The [default demo](simulation.md) now uses 307 senders.

The [backend benchmark](../tools/benchmarks/demo.ts) measures a compiled server
under a fixed load. The [rider and GPS trials](#riders-and-gps-devices)
vary the two populations independently. The [browser measurements](#browser-measurements) cover
cold page loads, search and map gestures. For the default fleet size and
the service assumptions, see [simulation](simulation.md).

## Shared local service · 26 December 2026

### Cold rider map

The first comparison below covers map loading and compression through
`9487e8d`. The [navigation comparison](#navigation-and-search) measures
the subsequent interface changes against that build.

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

### Navigation and search

The updated rider remembers where a list was scrolled, keeps its selection
through live updates and offers shortcuts for long searches. In phone
emulation the stop heading took **37.5 ms longer** to appear. Search took
3 ms longer and selecting the second stop took 2 ms less. Desktop search
was unchanged. The main script grew from 132,004 to 134,457 encoded bytes;
the initial stylesheet grew from 14,416 to 14,964 bytes.

| Median | Phone `9487e8d` | Phone updated | Desktop `9487e8d` | Desktop updated |
| --- | ---: | ---: | ---: | ---: |
| Stop board heading (ms) | 1,327 | 1,364.5 | 56.5 | 55.5 |
| First vehicle marker (ms) | 1,444.5 | 1,465.5 | 115.5 | 88 |
| Valley overview (ms) | 1,509.8 | 1,531.2 | 103.2 | 78.9 |
| Local roads (ms) | 1,903.8 | 1,928.0 | 167.1 | 141.8 |
| Encoded resource bodies (bytes) | 501,153 | 505,390 | 565,720 | 569,564 |
| Open search (ms) | 62.5 | 65.5 | 20 | 20 |
| Choose Dhulikhel from Koteshwor (ms) | 35.5 | 33.5 | 9 | 8.5 |

Use the same browser, throttling, routes and timing boundaries as above.
Serve the two web builds with the same compiled server on separate
loopback ports and isolated practice databases. Run six rounds, each with
both sizes and builds in fresh contexts. Reverse the build order each
round. All 24 loads completed without a page exception. The two fleets
move independently. Of the 4,237 additional bytes in the phone median,
3,001 came from the main script and stylesheet and 1,236 from the live
response. Phone heading times ranged from 1,287–1,336 ms before and
1,355–1,371 ms after. Both the heading and local roads appeared later
in all six matched phone runs. The road timing ranges overlapped.

Host load matters. In an earlier interleaved comparison on a busier host,
the same `9487e8d` phone search took 94 ms and an intermediate version
took 113.5 ms. For two smaller experiments, replay identical responses
from the 210-stop catalogue, wait for fonts and network idle, then time
opening search and entering `Ra` through two animation frames. Alternate
order for 12 pairs per experiment with 4× CPU throttling. Opening with 16
instead of 32 stops gave nearly the same median (112.2 vs 112.5 ms), so
the list still starts at 32. Replacing the blurred map behind a phone
dialog with a plain overlay gave 91.4 vs 98.9 ms. These samples support
keeping the simpler phone backdrop. A physical device test is still needed.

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

## Riders and GPS devices

**First round · 26 December 2026 · local HTTP, Linux x64, Bun 1.5.0 AOT.**
These results used the first, row-based incremental format. The host used
an Intel Core Ultra 7 270K Plus and ext4. Budget outgoing bandwidth first.
At 300 reporting devices, 10,000 active riders consumed
about **68 Mbit/s** for GPS response bodies alone. This excludes initial
page loads, HTTP headers, TLS, retransmission and other endpoints. Leave
headroom for all of them. These short runs establish tested request rates
on this machine. They do not establish a production limit.

### Repeat a trial

Build the frontend and server as in the [benchmark](#repeat-the-backend-benchmark).
On Linux with a delegated systemd user manager and cgroup v2, run these
one at a time. The first number is active readers; the second is reporting
devices. No target URL or existing credentials are used. These commands
now run the [current format and resource limits](capacity.md#reproduce-the-experiment).
The earlier settings below describe how the measurements were made.

```sh
bun run capacity 10 100
bun run capacity 100 200
bun run capacity 1000 300
bun run capacity 1000 300 full
bun run capacity 1000 300 mixed
bun run capacity 1000 300 phones
bun run capacity 1000 300 spread
bun run capacity 1000 300 minute
```

- The [driver](../tools/benchmarks/capacity.ts) starts the compiled **live** service
  on an ephemeral loopback port with a fresh file database, registers
  `max(530, devices)` vehicles via the operator API and obtains a separate
  credential for each sender. Registration and the first fixes are untimed.
  The [road model](../backend/src/road-service.ts) runs outside the server.
  Gaps and bad readings are disabled here so a missed report fails the test.
  See the [receiver tests](../backend/test/traffic.test.ts) for those cases.
- Each virtual rider requests `/api/live` every five seconds with an
  independent cursor. `full` omits the cursor. Devices POST one fix every
  ten seconds, staggered in 50 groups. `spread` distributes the same
  reports individually over those ten seconds. `phones` tests five-second
  uploads in 25 groups using the same synthetic device credentials. `mixed` replaces
  about 2% of polls with a new guest, including a full feed, page, assets,
  session, catalogue, overview and a large street tile.
- Warm up for five seconds and measure for 20 seconds (`minute`: 60).
  Read times run from dispatch through downloading the gzip or plain body.
  Upload times include checking the acknowledgement. The client checks
  body length on every read and reconstructs each distinct cached response
  by ETag. It shares HTTP connections. It does not open a browser or a
  separate socket for every rider. `dispatchLagMs` measures scheduling
  delay separately. In the original runs a slot over 100 ms late or beyond
  256 pending jobs counted as missed. Errors, misses, missing updates, a
  sampled age of 18 s or more, a wrong fix count or a failed SQLite
  `quick_check` fail the run.
  The driver also compares each sender's final acknowledged timestamp
  with the stored row after timing stops.
- In this first round the server, SQLite and load generator shared a
  2 GiB memory limit, no swap, 1.5 CPU cores, 256 tasks and a 90 s
  deadline. The driver checked the cgroup and required more than 4 GiB
  available on the host. The ceilings of 50,000 readers, 2,000 devices
  and a product of 12 million limited test cost. `minute` and `mixed`
  capped the rider count at 5,000. The staged runs stopped on any
  failure, peak memory above 1,400 MiB, average group CPU above 105%
  of one core or a p95 over 100 ms on either endpoint. The current
  [four-core driver](capacity.md) has different limits.

### Rider demand and fleet size

The first three rows repeat the initial steps after tuning. The fourth
and fifth hold the rider count at 5,000 while changing the fleet. The last
two use smaller fleets at higher rider counts. All reads and GPS writes completed,
every reporting device advanced and the databases passed `quick_check`.

| Active riders | GPS | GET/s | POST/s | Read p95 (ms) | POST p95 (ms) | Bytes/read | Mbit/s out |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 100 | 2 | 10 | 1.02 | 1.20 | 1,554 | 0.02 |
| 100 | 200 | 20 | 20 | 1.77 | 3.15 | 2,926 | 0.47 |
| 1,000 | 300 | 200 | 30 | 0.91 | 2.98 | 4,297 | 6.88 |
| 5,000 | 1,000 | 1,000 | 100 | 0.52 | 4.79 | 13,858 | 110.87 |
| 5,000 | 2,000 | 1,000 | 200 | 1.20 | 6.39 | 27,656 | 221.24 |
| 40,000 | 300 | 8,000 | 30 | 1.39 | 5.19 | 4,310 | 275.80 |
| 50,000 | 200 | 10,000 | 20 | 0.37 | 1.44 | 2,880 | 230.36 |

At 1,000 riders and 300 GPS devices, the previous build sent 10,869 bytes
per full read (17.39 Mbit/s). Incremental reads cut that by **60.5%**.
Read/upload p95 was 0.92/3.40 ms before and 0.91/2.98 ms after. The
server's write count fell from 5,870,552 to 1,450,440 bytes by the
`wchar` measure below. The same comparison at 10 riders and 100 GPS
devices started at 3,945 bytes/read and 3.54/2.35 ms.

A repeat with the same new binary averaged 10,925 bytes in `full` mode
and 4,312 in `steady`. A follow-up check compared the latest stored
timestamp with each sender's last acknowledged fix, even if it arrived
after the last poll. All matched for 0, 101, 300 and 2,000 devices.

The 300-device ramp passed at 2,500, 5,000, 10,000, 20,000, 30,000 and
40,000 readers. GPS responses used 17.2, 34.2, 68.5, 136.8, 204.6 and
272.4 Mbit/s respectively. At a fixed 1,000 readers, 0, 100, 200, 300,
600, 1,000 and 2,000 senders used 0.12, 2.54, 4.67, 6.84, 13.33, 22.21
and 44.2 Mbit/s. With no devices, the roster still contained 530
vehicles; the live feed was 72 bytes. These sweeps preceded the last
traffic-table encoding change. The 600- and 1,000-sender sweeps also
preceded the page-size change.

In the final 40,000-rider repeat all 160,000 reads used deltas. Server
CPU averaged 17.7% of one core, the whole group averaged 40.0%, and
the group peaked at 161.5 MiB with no throttling. Dispatch lag p95 was
1.05 ms. Short timings varied: the first 40,000-rider read p95 was
0.39 ms. With 200 devices the driver reached its 50,000-rider ceiling:
200,000 reads, 400 accepted uploads and a group peak of 125.3 MiB.
The system stayed within the test budget. A 100 Mbit/s link would
already run out of outbound bandwidth between the 10,000- and
20,000-rider steps at 300 devices, even with no other traffic.

### Separate HTTP connections

A second check used a dedicated Node 24 `http.Agent` with one keep-alive
socket per rider. Start a compiled loopback demo with 300 traffic-profile
senders, 100% equipped, no radio gaps and a disposable SQLite file.
Stagger the first reads over five seconds. Repeat three times at five-second
intervals, echoing the previous cursor. Require a distinct local port per
rider, the same socket on every repeat, a matching base on every delta
and newer capture times from all 300 senders. Both processes ran under
the 2 GiB, 1.5-core cap, with a 16,384 file descriptor limit per process.

| Open sockets | First GET p95 (ms) | Update p95 (ms) | Successful updates | Group peak (MiB) |
| ---: | ---: | ---: | ---: | ---: |
| 10 | 4.99 | 2.45 | 30 | 76.2 |
| 100 | 1.84 | 1.34 | 300 | 60.1 |
| 1,000 | 0.89 | 0.66 | 3,000 | 90.8 |
| 2,500 | 0.67 | 0.47 | 7,500 | 135.4 |
| 5,000 | 0.69 | 0.41 | 15,000 | 203.1 |
| 10,000 | 3.44 | 0.43 | 30,000 | 333.5 |

These are real local TCP connections with synthetic readers. HTTP headers,
client memory and socket state differ with TLS, HTTP/2 and a reverse proxy.
No test opened thousands of graphical browsers.

For a synchronized burst instead, [the worker test](../tools/benchmarks/load-riders.ts)
sends 500 concurrent full reads every five seconds for nine rounds.
In consecutive trials under the same cap, the previous and updated servers
both completed 4,500 reads with p95 of 36 ms. Maximum latency was 43 and
42 ms respectively. The same standalone worker advanced all 307 devices
on both servers. Earlier runs on the updated server reached 41 ms at p95
and 48 ms while browser tests ran concurrently.

### How often to report

Start with a ten-second device interval and a five-second refresh on
visible rider pages. At 300 devices and 1,000 readers, each synthetic
device sent about 157 bytes of JSON per fix, or 56 kB per hour. Each
active reader received about 3.1 MB per hour at the short-run average.
Over a longer 60-second window, all 12,000 reads and 1,800 writes
completed. As traffic evidence built up the mean response rose to 4,625
bytes (7.40 Mbit/s). Real reports may include accuracy, longer IDs and
extra headers.

- **Faster reporting:** five-second uploads reduced the oldest sampled
  reading from 10.81 to 5.81 seconds. They doubled the reports to 60/s
  and raised rider traffic from 6.88 to 13.23 Mbit/s. The foreground
  [phone sender](../frontend/src/tracker/sender.ts) already limits
  itself to one outstanding request and at most one new fix per five seconds.
- **New riders:** adding four cold guest launches per second at the same
  active reader count raised body traffic from 6.88 to 24.25 Mbit/s.
  Across 80 arrivals the 880 extra reads averaged 539,487 bytes per
  arrival. This is a specific asset sample; a browser may reuse downloaded
  files or request different tiles. Serve fingerprinted assets from cache.
- **Planning a link:** for a first estimate in Mbit/s, multiply bytes per
  refresh by active riders, divide by five and multiply by 8/1,000,000.
  Add the cost of new arrivals, then budget separately for network overhead,
  bursts and sustained traffic as road observations accumulate.

### Polling, SSE and POST

Keep authenticated `POST /api/telemetry` for uploads. Each device needs an
individual acknowledgement or rejection. Server-sent events (SSE) only
carry data from the server to the rider. The shipped rider app uses
[incremental GET](architecture.md#caching-and-drawing) with full responses
on first use and after a gap.

To compare delivery costs, advance 300 road drivers at ten-second intervals
with half reporting between successive five-second frames. Build up five
minutes of simulated traffic before measuring the next 60 frames. Recreate
each full fleet from the update and compare all public fields. The average
sizes below exclude headers and the first full fleet.

| Body, same data | Bytes/update |
| --- | ---: |
| Full JSON, gzip 4 | 14,023 |
| Changed fixes and all current traffic tables, gzip 4 | 6,011 |
| Changed fixes and changed traffic tables, gzip 4 | 5,054 |
| Same incremental GET, Brotli 5 | 4,930 |
| Plain SSE with event IDs | 14,569 |
| Continuous gzip 4 SSE with a sync flush per event | 4,213 |

For example, at 5,054 bytes per refresh and four new guests per second,
the estimated body rate is **58 Mbit/s for 5,000 active riders** and
**98 Mbit/s for 10,000**. This combines two separate samples. A 100 Mbit/s
uplink would leave very little room at the second rate.

Compressed SSE saved about 17% over gzip polling on an uninterrupted
stream, plus the HTTP requests. With a full-fleet restart every 30, 60
or 300 seconds the stream averaged 6,071, 5,134 or 4,374 bytes/event.
Quick reconnects can reuse a recent base. A separate Chromium prototype
sent the last event ID on two forced reconnects. It received an update
and then a full fleet. A loopback Bun prototype with 1,000 open plain SSE
streams delivered 3,000 updates at 29.5 ms p95 from broadcast to receipt.
The process grew by 59 MiB including **both** clients and server. The
prototype did not isolate server memory or measure proxy buffering.

Polling keeps visibility cancellation, bounded requests and recovery on
an ordinary HTTP endpoint. Revisit SSE if sustained sessions dominate
and the intended proxy can flush compressed frames promptly. Test slow
connections, tab suspension, reconnect bursts and per-client queue limits
there before changing the transport.

### Visible map updates

The table here covers the first incremental encoding. See the
[current full and incremental sizes](capacity.md#a-smaller-full-fleet)
and [repeat on throttled Chromium](capacity.md#refreshing-a-visible-map)
for the update using movement columns and section changes.

In Chromium at 390 × 844 with 4× CPU throttling, 100 ms latency and
250 kB/s download, open the map, observe three updates, then follow one
vehicle through another refresh. A separate client aimed for 200 live
reads/s. Both web builds used a compiled demo server with the same
settings and no radio gaps. Values are medians over three refreshes and the longest
animation-frame interval overlapping any of the first 450 ms after a
response. This is a short emulation with independently moving vehicles.

| GPS | Full → incremental bytes | Request ms | Longest frame interval ms |
| ---: | ---: | ---: | ---: |
| 300 | 10,148 → 4,160 | 150 → 126 | 33 → 33 |
| 2,000 | 65,620 → 27,024 | 370 → 211 | 83 → 33 |

Both builds kept the selected vehicle. The final samples averaged about
60 animation callbacks per second, with no interval exceeding 50 ms.
A previous incremental run at 2,000 devices had a
67 ms interval. These results do not guarantee smoothness on a physical
phone. The map still animates only between suitable observed positions
for real vehicles. A missed reading cannot turn into an invented trip.

The default stop now forecasts only serving lines. In a separate Bun
test at Ratna Park with 2,000 units, median board construction fell from
1,262 to 243 µs. The [equivalence test](../packages/transit/src/transit.test.ts)
compares each pilot stop with the whole board, including scheduled
turnarounds. Journey planning retains the full departure index.

### SQLite writes

One reader or thousands share the [same one-second snapshot](architecture.md#caching-and-drawing).
The database keeps one latest fix per device, plus counts, distance and
elapsed time for each directed road section in five-minute buckets.
The [writer](../backend/src/telemetry.ts) commits up to 64 reports already
waiting in the same event-loop turn. No timer waits to fill a batch.
Each report keeps its own authentication, assignment and validation checks.

For 300 devices reporting individually, about 33 ms apart, there is
little opportunity to share commits. In two 20-second trials with 1,000
riders the previous build wrote 6,586,968 bytes and the new build wrote
1,592,968 bytes, a 75.8% reduction. Upload p95 was 1.49 and 1.00 ms.

With 600 synthetic devices, seed one fix each and replay 1,000 groups of
12 reports at simulated 200 ms intervals. Sample the fleet after every
fifth group. Linux `/proc` `wchar` counts bytes passed to write calls,
including WAL and checkpoints. It does not measure physical flash wear.

| 12,000 reports | Write bytes (`wchar`) |
| --- | ---: |
| Separate commits, 4 KiB pages | 98,225,240 |
| Grouped commits, 4 KiB pages | 78,617,432 |
| Grouped commits, 2 KiB pages | 45,242,056 |
| Grouped commits, 1 KiB pages | 24,671,168–24,673,216 |

Every replay ended with 10,250 section samples, the same final fleet
checksum and a clean `quick_check`. The smaller pages cut repeated writes
of neighbouring rows. They can cost more on reads: in the paired page-size
test 600-vehicle snapshot p95 was 886–915 µs at 1 KiB and 688–850 µs at
4 KiB. **Only new files** default to 1 KiB, with a checkpoint threshold of
4,000 pages. Existing operator databases keep their page size. WAL and
`synchronous=NORMAL` are unchanged; a power loss can lose recent commits.

With 403,200 synthetic traffic rows (100 per bucket for 14 days), SQLite
used the primary key to read only the current and previous buckets.
Section speeds took 53 µs at p50 and 61 µs at p95. A complete snapshot of
1,000 vehicles including those speeds took 649 and 924 µs respectively.

Forcing SQLite to start with fixes instead of scanning vehicles in ID
order improved the median row query from 344 to 73 µs at 100 fixes among
2,000 registrations. At 2,000 fixes it slowed from 1,199 to 1,415 µs.
At 300 fixes among 530 registrations the default plan was already faster
(170 vs 184 µs). Keep the default join order: the query runs at most
once a second during steady polling and changing it penalized busy fleets.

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
uses Bun gzip level 4; [geography checks](geography.md#rebuild) use Bun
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
