# Second round: what held back the next request?

27 December 2026 · [Earlier charts](README.md) · [Run the experiment](../capacity.md#reproduce-the-experiment) · [Trial data](trials.csv)

The [previous release](https://github.com/shreeyam-01/GPS_with_database/commit/f9052ef915224223507d4cfdc2c5e01cee47f55b)
could answer 24,000 rider GETs/s while accepting 30 GPS reports/s.
We varied one population at a time, starting with the busiest process.
Every rider needs a full fleet in the first five seconds. After that,
each rider gets one update every five seconds. A moving device submits
one authenticated fix every ten seconds.

The Linux group limited **everything together** to four CPU equivalents
and 8 GiB, including the clients, proxy, SQLite, server and file cache.
The tests reuse client connections on loopback. A rider count represents
demand for polling; typing into search happens entirely on the phone.
The [independent socket tests](../capacity.md#individual-connections-for-both-riders-and-trackers)
and [link budgets](../capacity.md#allow-for-a-full-refresh) answer different
deployment questions.

| What limited the next step? | What changed | Evidence |
| --- | --- | --- |
| Rider proxy CPU at 24,000 GET/s | nginx for riders, Caddy for managed GPS | [2.52 → 1.03 group cores](#what-if-bun-terminates-tls). Direct Bun TLS used 0.72. |
| Extra TLS handshakes in the generator | Limit concurrent HTTP requests to 64 for a comparison | [2,169 → 64 connections](#did-tls-connections-get-reused) at 32,000 GET/s. The queue still has a hard limit. |
| Fleet reads delaying GPS commits | Read changed rows and verify the frame against full SQL | [39.72 → 14.38 ms GPS p95](#the-gps-writer-and-the-map) at 5,000 reports/s over local HTTP. |
| Repeated text processing during vehicle search | Reuse names and IDs until the next fleet | [5.35 → 4.60 ms](#rider-search) for later keys in throttled Chromium. First-key results varied. |
| A 500 Mbit/s link during an edit | Cache immutable files outside the link and send the rename incrementally | At 15,000 riders: [456 → 124 Mbit/s modeling 90% hits](#what-buys-the-most-headroom), [456 → 102 with an empty local cache](#an-empty-nginx-cache) that filled once. |

## Start small

Scale up both populations together over nginx and the streaming GPS
gateway. These 20-second runs include every scheduled request after the
initial full read per rider. At small sizes a larger fraction of clients
pay for the first read of a new frame, so p95 need not rise with demand.

![Scaling together from 10 to 1,000, GET p95 was 2.39 to 1.89 ms, GPS p95 was 4.35 to 2.09 ms and group memory peaked at 203 MiB.](joint.svg)

| Riders / GPS | GET/s | Fixes/s | GET / GPS p95 ms | Group cores | Peak MiB | Missed / failed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 / 10 | 2 | 1 | 2.39 / 4.35 | 0.015 | 130 | 0 / 0 |
| 100 / 100 | 20 | 10 | 2.38 / 3.31 | 0.053 | 130 | 0 / 0 |
| 1,000 / 1,000 | 200 | 100 | 1.89 / 2.09 | 0.277 | 203 | 0 / 0 |

For a lower bound with almost no data, the [empty-feed trial](../capacity.md#where-each-millisecond-went)
measured 0.68 / 1.19 ms at p50 / p95 over local HTTP with ten riders.

## Rider HTTPS

**Observation.** At 120,000 riders the proxy used six times as much CPU
as the compiled application. To test whether changing it helped, hold
Bun, the database, device authentication, TLS verification and the load
schedule fixed. Use 300 native gRPC streams through a Caddy mTLS site.
Prepare the rider connection pool with 96 simultaneous health checks.
Then measure 20 seconds **after** the full wave.

![Group CPU dropped from 251% to 99% of one core at 120,000 riders. GET p95 dropped from 1.27 to 0.65 ms.](proxy.svg)

**Result.** With nginx on the rider site, combined proxy CPU fell from
175.93% to 31.05% of one core. The entire group's peak memory fell from
249 to 212 MiB and GPS p95 from 1.83 to 1.24 ms. Both configurations
delivered all 480,000 updates and 600 receipts. Both formatted access
logs and discarded the output. The nginx fixture logs three timing and
status fields, disables response buffering and reuses upstream connections.
This compares configurations, including their logging and TLS libraries.

### What if Bun terminates TLS?

Repeat with the updated server and preallocated timing buffers. This
time the nginx fixture uses the [deployment snippet](../../deploy/nginx.conf)
with loopback addresses and disposable certificates. The direct control
uses a [separate compiled entry point](../../tools/benchmarks/direct.ts).
It serves the same Hono application over verified TLS. The same Caddy
hardware site checks the client certificate and proxies the GPS streams.
All six rows passed, including 2.16 million timed GETs and 3,600 receipts.

![At 24,000 reads per second, Caddy, nginx and direct Bun TLS used 2.52, 1.03 and 0.72 group cores. GET p95 was 1.90, 0.70 and 0.50 ms.](tls.svg)

At 120,000 riders the three group peaks were **255, 211 and 212 MiB**.
The server plus proxies used 2.06, 0.61 and 0.32 cores respectively.
The last option saved 0.29 cores over nginx on the serving side. The
generator itself used 0.39 cores in the direct trial. The timed bodies
alone needed 523–525 Mbit/s. The initial bodies over nginx needed
**1,372 Mbit/s**. Faster TLS does little for a saturated link.

**Decision at this stage.** Choose [nginx for rider HTTPS](../deployment.md#nginx-for-riders).
At 120,000 riders it saved about 1.45 cores in the proxy processes while retaining
HTTP/2, upstream reuse, request limits, a separate TLS boundary and timing
logs. We kept Caddy for hardware mTLS and gRPC in this round, then
[tested nginx on both sites](nginx.md). The [nginx trial](../../tools/benchmarks/nginx.ts)
uses one foreground process on loopback. The host must also provide certificate
renewal, monitoring and file descriptors for independent connections.
Keep Caddy for both sites where automatic issuance matters more than the
CPU difference. If an existing edge already manages these functions,
test a protected Bun origin. The direct control lacks rider access logs
and a certificate rotation procedure. Plain HTTP stays on loopback.

**Reload test.** In-place replacement within the same second left the
old certificate visible in the first local trial. After replacing the files
with new inodes, one check switched back while both workers could still
accept requests. The [smoke test](../../tools/mtls-smoke.py) now checks
the peer certificate on successive live GETs through a reload and a
rollback. Both HTTPS JSON and gRPC runs passed with verified local
certificates, an existing operator session, a separate GPS listener and
HTTP/2 negotiation. This did not exercise public certificate issuance.

### One connection per rider and tracker

How much memory would thousands of open connections cost? Repeat the
[independent Go client procedure](../capacity.md#individual-connections-for-both-riders-and-trackers)
with nginx for riders and Caddy for GPS. Give the nginx worker 16,384
connections and each process 16,384 file descriptors. Require TLS 1.3,
one HTTP/2 connection per rider and a separate mTLS connection per tracker.
Use one test client certificate, a distinct token for every tracker and
a new timestamp at a fixed position every ten seconds. Check every
receipt against SQLite, including integrity and the stored coordinates.

![Separate sockets through nginx for riders and either Caddy or nginx for GPS. With Caddy, the original 10,000 / 300 and 6,000 / 2,000 runs peaked at 1,375 and 1,349 MiB.](sockets.svg)

| Riders / GPS | Arrival s | First GET p95 ms | Update p95 / max ms | Highest GPS p95 ms | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1,000 / 300 | 5 | 2.877 | 1.425 / 3.722 | 2.034 | 293 |
| 10,000 / 300 | 15 | 3.033 | 0.790 / 3.590 | 1.782 | 1,375 |
| 6,000 / 2,000 | 15 | 2.834 | 1.055 / 12.615 | 1.472 | 1,349 |

Across the [three original split runs](connections.csv) (`gps_proxy=caddy`,
`run=1`), riders received 17,000 full
fleets and 16,001 updates during arrival, then 51,000 updates on their
original connections. All 10,100 GPS receipts matched. GPS p95 is the
highest of the ten-second windows with riders present. No window had
CPU throttling. The group peak includes both Go generators. The tests use
gzip with no guest assets or link cap. The moving-fleet gateway runs below
share connections and answer a separate question about request rates.
The [follow-up](nginx.md#individual-connections) includes the nginx GPS
rows in the chart and the repeat with 10,000 riders.

## The generator queue

The first split-proxy ramp passed at 140,000, 160,000 and 180,000 riders.
At 200,000 the application still looked fast: 2.69 ms GET p95, 1.60 ms
GPS p95 and 1.52 cores for the whole group. But the client reached
**512 pending jobs and missed 20 of 800,000 reads**. All 600 GPS reports
arrived. Recording just HTTP errors would have made this look successful.

The driver had been growing three arrays of timings. Preallocate them
from the offered rate and keep the actual sample counts. Check against the
same server first. The 96-request pool, 512-job cap, 100 ms scheduling
deadline and [stop rules](../capacity.md#reproduce-the-experiment) stay in force.

One 120,000-rider control with the new timing buffers stopped after 9.30 s
and 21 misses. A fresh ramp through 60,000 and 120,000 passed. Keep the
bounded allocation for predictable sample storage. It did not fix the
queue. At 24,000 reads/s, a pause of just 21.3 ms can exhaust 512 slots.

![At 200,000 riders the original nginx run missed 20 slots and direct TLS missed 21. With only 64 active client requests, nginx passed with 509 of 512 jobs outstanding at peak.](pressure.svg)

With the new server, 160,000 readers completed 640,000 updates and all
600 GPS receipts in 20 seconds. The next trial, at 180,000, reached the cap
after 14.83 s, with zero HTTP failures and 21 missed slots. The first
180,000 pass is useful evidence of variability. Do not plan a service
around that short success.

**Can direct TLS go higher?** It completed 160,000 and 180,000 readers.
At 180,000 that meant **36,000 GET/s**, 30 GPS receipts/s, 1.12 group
cores and 240 MiB peak. GET / GPS p95 was 1.78 / 1.93 ms. The first
five seconds needed **2.08 Gbit/s** for bodies alone, falling to
797 Mbit/s for updates. The 200,000 attempt stopped at 10.27 s after
409,843 updates and 308 receipts. Again there were 21 missed slots,
zero HTTP failures and plenty of CPU left.

**Skip the 96 preparatory health requests.** With nginx, both 1,000 and
60,000 passed. At 120,000 the full wave also passed, but the client
lost 21 slots after 15.56 s of timing. The longest shared response took
55.46 ms. Preparing connections cannot guarantee steady delivery.

**Hold the load for a minute.** On the first nginx run at 120,000 / 300, all
**1,440,000 updates and 1,800 GPS receipts** passed. GET / GPS p95 was
0.72 / 1.38 ms; Bun, proxies and generator averaged 0.27, 0.33 and 0.42
cores. Group peak was 272 MiB. Background compression saved at least
389 MB of timed bodies, yet the full wave still needed 1.37 Gbit/s.
At 160,000 riders the next minute attempt passed warmup but stopped just
232 ms into timing, with 7,122 reads, seven GPS receipts and 21 misses.
The short-window CPU rate there says little about sustained capacity.

**Repeat after adding rename support.** The 120,000 / 300 nginx run
also proved variable. It stopped after 18.38 seconds with 440,542 updates,
551 receipts and 21 misses. GET p95 was still 0.74 ms, yet a shared GET
took 51.29 ms. The slowest first observation of a frame took 1.83 ms;
the largest delay before dispatch was 7.82 ms. There were no HTTP errors
or throttles. The matching direct Bun TLS run completed the full minute
with GET / GPS p95 of **0.52 / 1.37 ms**, 0.76 group cores, 247 MiB peak
and 359 pending jobs at most during timing. Its full wave of bodies
needed 1.38 Gbit/s.

**Repeat and step down.** Direct TLS completed a second minute at
120,000 riders with 0.45 / 1.12 ms GET / GPS p95, 0.69 group cores and
249 MiB peak. Together the two runs delivered 2.88 million updates and
3,600 receipts. With nginx and the original 96-request client limit,
step back to **60,000 riders**. Both minutes passed at 12,000 reads/s.
GET p95 was 0.61 / 0.67 ms, GPS p95 was 0.97 / 1.01 ms, and the timed
queue peaked at 165 / 158 jobs. The full wave still needed 679–684 Mbit/s
for response bodies alone.

![Completed reads, group CPU and memory, queue peaks and missed slots in the one-minute trials. An incomplete bar means the trial stopped early.](minutes.svg)

The final groups in this chart come from the [later one-proxy comparison](nginx.md).
The split runs in this section used Caddy for GPS.

**A scheduling experiment we dropped.** Give the event loop a turn with
`setImmediate` after 96 consecutive dispatches without sleeping. Keep
absolute deadlines, the pool and the admission limit fixed. At 160,000
readers the generator yielded 25 extra times in 20 s and still reached
451 pending jobs. At 180,000 it completed 179,989 initial reads and
missed eleven before timing could start. This row has no timed JSON;
the successful steps are labeled `yield` in the table. A slow spell can
involve client scheduling, TLS or the service. This test alone cannot
attribute all 512 outstanding jobs to one of them.

### Did TLS connections get reused?

The generator allowed **96 active HTTP requests**. Bun 1.5.0 has
[64 idle TCP slots](https://github.com/oven-sh/bun/blob/bun-v1.5.0/src/http/HTTPContext.rs#L25)
in this pool. A burst can open more connections than the client can
keep idle, adding handshakes to the next burst. To check, count nginx
requests with `$connection_requests` equal to one. Include the readiness
check, preparation, five seconds of initial fleets and 20 seconds of
scheduled reads. This counts connections that carried HTTP traffic.

At **60,000 / 120,000 / 160,000** riders, the generator used **106 / 702 /
2,169** rider connections. All three trials passed. The diagnostic log
showed HTTP/1.1 on every first request, with no TLS session resumption.
The [separate client test](#one-connection-per-rider-and-tracker) used
HTTP/2. These shared-pool numbers describe the local Bun driver.

![At 160,000 riders, reducing generator concurrency from 96 to 64 lowered the number of connections from 2,169 to 64. The slowest timed GET fell from 38.60 to 9.36 ms.](reuse.svg)

**Retest at 64 active requests.** All three runs used **64 connections
each**, with no extra handshakes after preparation. Across the six trials
the server delivered 2.72 million updates and acknowledged 3,600 reports.
At 160,000 readers, the slowest timed GET fell from 38.60 to 9.36 ms;
peak outstanding jobs fell from 367 to 328. At 60,000, the slowest GET
rose from 4.57 to 7.74 ms. Group CPU at 160,000 rose slightly from 1.22
to 1.24 cores. This change removes connection churn in the generator.
The six runs all completed, so they cannot establish the cause of the
earlier missed slots.

**Repeat for a minute.** At 120,000 riders and 300 trackers the 64-request
generator passed twice, with **2,880,000 reads and 3,600 GPS receipts**
between the two runs. Each used 64 rider connections throughout.

| Run | GET p95 / max ms | GPS p95 / max ms | Peak jobs | Group CPU | Peak MiB | Initial / steady bodies Mbit/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 0.58 / 13.18 | 1.07 / 13.28 | 323 | 95.08% | 257 | 1,373 / 564 |
| B | 0.55 / 11.99 | 1.19 / 12.93 | 312 | 97.73% | 248 | 1,369 / 552 |

This gives a repeatable **local one-minute** workload at 24,000 GET/s.
It still takes over 1 Gbit/s to introduce the riders in five seconds.
Use the 64-request comparison for high-rate nginx tests and keep 96 as
the common control for the three TLS endpoints. No setting on the
deployed rider application needs to change for this experiment.

The maintained counter gave exactly 64 and 96 connections in the two
1,000-rider checks. Both delivered all 4,000 updates and 600 receipts.
In the table, `socket` and `pool64` used the earlier diagnostic with
timing and protocol fields. `fixed` uses the count-only version.

**Push the 64-request generator further.** All three fresh nginx runs
kept 64 connections. In 20 seconds each, they delivered a combined
**2,160,000 updates and 1,800 receipts** with zero misses, errors or
throttled intervals. Each row includes a separate five-second full wave.

| Riders | GET/s | GET / GPS p95 ms | Slowest GET ms | Timed peak jobs | Group cores | Peak MiB | Initial / steady bodies Mbit/s |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 160,000 | 32,000 | 0.68 / 1.46 | 8.15 | 292 | 1.26 | 224 | 1,843 / 712 |
| 180,000 | 36,000 | 0.68 / 1.27 | 9.93 | 392 | 1.43 | 253 | 2,066 / 786 |
| 200,000 | 40,000 | 0.75 / 1.31 | 11.91 | 509 | 1.49 | 245 | 2,305 / 884 |

**Stop at 200,000.** The queue had just three free slots at its peak.
At this rate 12.8 ms of arrivals can fill it from empty. This single pass
measures how quickly a local group can serve shared reads. The initial
body rate alone is over twice a 1 Gbit/s link.

**Return to 160,000 for two minutes in separate processes.** This is the
highest rate we repeated for a minute in this round: **32,000 GET/s and 30 GPS
reports/s**. Each pass completed 160,000 full fleets during startup, then
1,920,000 updates and 1,800 GPS receipts. No slots were lost. All 300
final capture times matched SQLite in both runs. The earlier 96-request
attempt stopped at 232 ms; the minutes chart includes that failure.

| Run | GET p95 / max ms | GPS p95 / max ms | Peak jobs | Group CPU | Peak MiB | Initial / steady bodies Mbit/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 0.64 / 13.73 | 1.26 / 14.57 | 467 | 124.99% | 305 | 1,843 / 745 |
| B | 0.68 / 11.67 | 1.33 / 11.75 | 374 | 127.93% | 285 | 1,835 / 744 |

The 64 connections carried the whole rider load. The client saw at
least 510 MB of background compression savings in each minute. Even so,
steady bodies alone exceeded the **700 Mbit/s** planning budget for a
1 Gbit/s host. At this point a test of the actual egress limit is more
useful than a higher local polling rate.

**Direct TLS control.** With the original client limit of 96, direct
Bun TLS passed a single minute at 160,000 / 300. GET / GPS p95 was
0.70 / 1.60 ms. The slowest GET took 30 ms, the queue reached 429 jobs,
and the group used 0.96 cores and 287 MiB peak. Bodies needed 1,831
Mbit/s at startup and 754 Mbit/s during timing. Use the [matched TLS
comparison](#what-if-bun-terminates-tls) to isolate the proxy cost;
the 64-request minutes above also change the client.

To repeat, change only the generator's HTTP limit. Issue the same 96
health checks and leave the outstanding job cap and absolute deadlines
unchanged. The [nginx fixture](../../tools/benchmarks/nginx.ts) has a
count-only option; it records no request details.

```sh
AAYO_NGINX_POOL=96 bun run capacity 1000 300 https-grpc-preconnect --nginx
AAYO_NGINX_POOL=64 bun run capacity 1000 300 https-grpc-preconnect --nginx
AAYO_NGINX_POOL=64 python3 tools/benchmarks/run.py riders --steps 6
# Only after the preceding rate passes, run this twice:
AAYO_NGINX_POOL=64 bun run capacity 120000 300 https-grpc-preconnect-minute --nginx
# After the smaller minutes pass, test 160,000 briefly first:
AAYO_NGINX_POOL=64 bun run capacity 160000 300 https-grpc-preconnect --nginx
# Only after that passes, run this twice:
AAYO_NGINX_POOL=64 bun run capacity 160000 300 https-grpc-preconnect-minute --nginx
```

## The GPS writer and the map

**Start with the hardware path.** Hold 1,000 riders at 200 GET/s.
Use nginx for riders, Caddy for mTLS and a separate gRPC stream per
moving device. At 10,000 streams, all 20,000 reports, 4,000 reads and
10,000 final capture times passed in 20 seconds. GET / GPS p95 was
1.68 / 1.19 ms, yet GPS p99 reached 8.29 ms. Combined proxy RSS at the
end was 761 MiB; total group peak was 1,188 MiB. Neither CPU nor RAM
approached the limit. The 10,000-device gateway cap is a test boundary.

![At 1,000 riders, growing from 1,000 to 10,000 streams increased combined peak memory from 203 to 1,188 MiB.](streams.svg)

**More riders with 2,000 moving devices.** Hold 20,000 rider feeds
through nginx for a minute. All **240,000 incremental reads and 12,000
receipts** passed. GET / GPS p95 was **0.86 / 0.94 ms**, the maximum
timed queue was 61 jobs and the group peaked at 383 MiB. The server
and proxies used 0.38 cores and the generator used 0.22. The initial
five-second wave needed 1.38 Gbit/s; the following minute needed
523 Mbit/s for bodies alone. Despite 367 MB of observed Brotli savings
in that minute, this is still too large for a 500 Mbit/s link.

**Isolate the writer.** For more than 10,000 devices use the separate
`spread` workload with staggered authenticated JSON on loopback HTTP.
This removes the per-stream memory cost and changes the transport.

**Observation.** In a one-second replay of 50,000 moving vehicles, the
uncompressed API response took 38.21 ms at the median. A separate
full SQL read and conversion alone took 33.58 ms. This synchronous work
can delay the next GPS commit even when average CPU is low.

**Change.** For at least 1,000 visible vehicles the writer remembers IDs
that might have changed. The next frame reads committed rows for those
IDs and checks for expiry and traffic changes across the fleet. An aborted
transaction can cause extra work but cannot expose the rejected position.
A changed assignment, stale base, clock reversal, membership change or
large update takes the full path. The ordinary full query remains the
reference for correctness.

![At 50,000 vehicles, the median time to assemble a public frame fell from 33.63 to 12.35 ms; 300 vehicles still take the original path.](refresh.svg)

`bun run capacity:replay --refresh` alternated full and live query order.
All 155 pairs matched. This is an in-memory SQL and object construction
test. In a separate compiled replay through the API, the median at 50,000
fell from **38.21 to 16.95 ms**. Each restored snapshot matched the full
response. The first complete fleet still pays for a full query.

![At 50,000 devices, GET p95 fell from 41.51 to 9.22 ms and GPS p95 from 39.72 to 14.38 ms.](ingest.svg)

**Retest.** Repeat direct HTTP with gzip and 1,000 riders. At 50,000 devices,
both versions acknowledged 100,000 reports and delivered 4,000 updates in
20 s. All 50,000 latest timestamps matched SQLite. Timed queue peaks fell
from 457 to 249 jobs and group peaks from 878 to 747 MiB. Startup still
needed 418 slots. At 10,000 devices, GPS p95 rose from 0.51 to 0.75 ms
while p99 fell from 13.91 to 7.55 ms. The larger gains are at the two
highest rates. This is a writer stress test: a single first fleet can
already be 1.09 MB compressed.

## Shared compression

A higher Brotli quality saved bytes but took longer. On 30 mature
2,000-device updates, quality 5 averaged 17,135 bytes. Quality 9 averaged
16,905 and quality 11 averaged 15,778. The median time to finish quality
11 was 2.37 ms, compared with 0.15 ms at quality 5. Submitting the
background job took 28 µs at the median.

Keep quality 5 for immediate reads. On the eighth Brotli read of a compact
fleet or delta, try quality 11 in the background. At most two jobs can run
and each input must fit in 256 KiB. Busy or oversized frames skip the work.
Only a smaller result can replace the exact original encoding. The weak
ETag, cursor, decompressed bytes, freshness and cache policy stay the same.

![After five simulated minutes, the mean update shrank from 3,191 to 2,908 bytes for 300 trackers and from 17,131 to 15,772 for 2,000.](compression.svg)

The maintained replay uses 60 mature frames per fleet. At 2,000 devices,
median background completion took 12.89 ms for the compact fleet and
2.02 ms for a delta. Enqueueing took 42 and 24 µs respectively. In the
separate receiver-fault replay, the two fleets skipped 2,993 captures,
retried 524, and rejected 557 inaccurate fixes and 127 jumps. All client
reconstructions matched the full public snapshots.

**Realized savings.** At 120,000 readers, 478,731 of 480,000 timed
responses used a smaller encoding after the generator had seen both sizes.
That saved 109,110,690 body bytes during the 20 s interval, plus 72,559,489
in warmup. Comparing the sizes of the **same** frames avoids attributing
road or timestamp differences to the compressor. The initial bodies still
needed 1.37 Gbit/s.

## Rider search

![For a simulated vehicle ID at 2,000 vehicles, ranking the whole query fell from 3.183 ms to 0.694 ms in Node.](search.svg)

The [search comparison](../../tools/benchmarks/search.mjs) alternates
implementations for 30 pairs after six warmups. Test `B१२`, `demo-०००१`
and `KTM 0100`, matching every result and its order at each distinct
normalized prefix. `B१२` exercises a miss in the vehicle list; the
separate route search is excluded. For the ID at 2,000 devices the first key remained
about 0.38 ms. The remaining keys together fell from 2.80 to 0.32 ms.
Build the keys on the first non-empty vehicle query. A new fleet replaces
the keys and the positions together, including [renames](../../e2e/trips.spec.ts).

The **browser** effect was smaller. Six alternating pairs of production
builds used the same 300 or 2,000 demo vehicles, Chromium at 390 × 844
and 4× CPU slowdown. Dispatch each character of the first two queries,
record time through the next microtask, then wait for two animation
frames and compare displayed IDs. At 2,000, median synchronous time for
later keys fell from 5.35 to 4.60 ms. First keys rose from 13.7 to
14.5 ms. Median time to the second frame across all keys stayed near
33 ms. This is a scheduling proxy; it cannot establish handset paint
latency. No query text went to the server.

![At 2,000 vehicles, later keystrokes took 4.60 ms instead of 5.35 ms. The first took 14.5 ms instead of 13.7 ms. Time to the second frame barely changed.](typing.svg)

To repeat the [browser comparison](../../tools/benchmarks/browser.mjs),
save a trusted `frontend/dist` from `f9052ef` before building the updated
web app and server. Use Node 24 and Playwright Chromium. Supply the saved
directory as the only argument, for example:

```sh
node tools/benchmarks/browser.mjs .artifacts/benchmarks/2026-12-27/before
```

This launches a fresh in-memory demo on `127.0.0.1:29656`. Each sample
gets a new page with the same frozen positions. The two builds alternate
order by pair. Results must agree after each character, including the
hyphen that leaves the normalized ID unchanged. The script prints medians
for the first key, subsequent keys and time to the second animation callback.
In a fresh six-pair run at 2,000 vehicles, the first key took **14.55 →
15.20 ms**, later keys **5.55 → 4.75 ms**, and the second callback
**33.90 → 33.45 ms**. At 300 vehicles later keys took 5.30 → 4.90 ms.
One further repeat at 2,000 vehicles gave **14.80 → 14.70 ms** for the
first key, **6.10 → 4.95 ms** for later keys and **33.70 → 33.45 ms**
for the second callback. All three comparisons show a modest gain on
later keys. First-key results varied and frame timing barely changed.

## When a vehicle changes its name

The proxy comparison left another limit: bytes sent to riders. A name
change used to force a full fleet for everyone, even if the same vehicle
was still on the same line. A returning client can now send
`Aayo-Delta: names-v1` with its cursor. The [decoder](../../packages/transit/src/feed.ts)
applies the new name even when a vehicle has not moved. The server still
reads the full ordered fleet after the edit, checks identity and time,
and honors the original eight-second deadline. Older clients and guests
receive the replacement. A reassignment, a withdrawal, a new suggestion
link or two edits between server frames still invalidate the bases.

**Test.** After warmup, change the name through the authenticated operator
API. Over the next 20 seconds, replace one in 50 readers with a new guest
each cycle. Each guest requests a full fleet and eleven other files:
**471,930 immutable bytes** and **22,693 other bytes** in this build.
The offload test omits the seven immutable requests for nine guests out
of ten. The [shared link](../../tools/benchmarks/link.ts) paces encrypted
downstream bytes including headers, TLS and GPS replies, plus 6% for
packets. The trackers here use authenticated JSON on the rider endpoint.
Keep the same link, guest schedule and GPS count in each pair.

The seven full-recovery controls delivered 248,000 reads, 14,400 receipts
and 43,472 additional guest requests. At 500 Mbit/s with all traffic at
the origin, the first five seconds used **304.46 Mbit/s** at 10,000 / 300
and **273.68 Mbit/s** at 3,000 / 2,000. With 90% of immutable bytes served
elsewhere, 18,000 / 300 and 4,000 / 2,000 used 281.69 and 305.33 Mbit/s.
These rates leave at least 30% spare for those five seconds. Test with
more mature traffic history, cache misses and offline saves before sizing
a host. The cache here is a model; no CDN received these requests.

![Across six matched runs, a same-route name update cut first-cycle traffic by 24.6% to 58.7%. At 3,000 riders and 2,000 devices, the rate fell from 273.68 to 139.43 Mbit/s.](rename.svg)

**Returning riders.** In the six negotiated trials, 59,780 riders
applied a name update with the next position changes. All 1,220 new guests
in the first cycle got the complete fleet instead. Across four cycles
there were **244,000 reads, 13,800 GPS receipts and 4,880 new guests**.
All six passed with zero missed slots, HTTP failures and CPU throttles.
Peak group memory stayed below 130 MiB, including the link simulator.

At 3,000 riders and 2,000 devices on the 500 Mbit/s link, the first
five seconds fell from 273.68 to 139.43 Mbit/s, while the next 15 seconds
were nearly identical (142.78 and 142.67 Mbit/s). The benefit comes
from avoiding a synchronized replacement. Over the whole 20 seconds
the reduction was 19.2%. GPS p95 moved in both directions across the
six pairs. The change saves bandwidth; keep the [full recovery budget](../capacity.md#allow-for-a-full-refresh)
for restarts and unrelated fleet changes.

### What buys the most headroom?

Hold the two populations fixed at **15,000 riders / 300 GPS**. Keep
60 new guests arriving every second and send the same edit. Vary only
two choices: whether a returning rider can apply the rename and whether
the origin serves every immutable file. All four 20-second runs passed.

![At 15,000 riders, full-recovery traffic fell from 455.76 to 344.37 Mbit/s with name updates, to 237.56 with 90% static offload alone, and to 124.04 with both.](cache.svg)

**Serve immutable files at the edge first.** It saved about 218 Mbit/s
in the first five seconds even with older clients. A name update alone
saved 111 Mbit/s. With both, the first five seconds used **124.04 Mbit/s**,
down 72.8%. A new guest still downloads the files. During the following
15 seconds, origin traffic stayed near 345–346 Mbit/s without a cache
and 126–127 Mbit/s with one, regardless of the rename format. That is
why the [Cloudflare option](../capacity.md#hosting-assumptions) targets
only content-hashed public assets. Keep the fleet uncached.

**Push until the link fills.** With 20,000 riders, 300 moving devices
and all files at the origin, the legacy replacement used 608.52 Mbit/s
over the first five seconds on the 1 Gbit/s link. Change only the cap
to 500 Mbit/s. The trial stopped after **3.64 s** at **499.82 Mbit/s**.
The group used 0.59 cores and 118 MiB, yet the queue filled, 21 jobs
were missed and GET p95 reached 100.92 ms. Of the scheduled work,
11,968 live reads and 90 receipts completed before shutdown. This was
a bandwidth failure even with the faster proxy.

Repeat at 500 Mbit/s with name updates. This time **80,000 reads and
600 receipts** completed. The queue peaked at 37 jobs. GET / GPS p95
was 1.45 / 1.91 ms. The first cycle still used 460.38 Mbit/s, leaving
only 7.9% of the link free. This cannot cover a restart with 30% in
reserve, so the host target stays lower. Reproduce each arm separately:

```sh
bun run capacity 20000 300 https-recovery 500 --nginx
bun run capacity 20000 300 https-rename 500 --nginx
```

### An empty nginx cache

The 90% scenario above omits requests at a chosen hit rate. To measure
the cache fills, have every guest actually fetch all eleven files.
Run a [second nginx process](../../tools/benchmarks/nginx.ts) on loopback
with its own TLS certificate and a new, empty cache for each trial. Route
only the seven fingerprinted files through it. The other four requests,
all live reads and every GPS upload still go to the rider origin.
Verify that the asset listener rejects `/api/live` before the test.

```text
Guest → asset nginx → cache hit: return file
                    → miss or bypass → shared 500 Mbit/s link → rider nginx → Bun
Guest, rider or GPS → other requests → same 500 Mbit/s link  → rider nginx → Bun
```

Both hops use verified HTTPS. The link limits encrypted responses from
the origin. Bytes from the asset listener to guests count toward client
downloads but do not cross the origin link. The [driver](../../tools/benchmarks/capacity.ts)
compares each first decoded file with the build, checks every subsequent
encoded copy and counts `HIT`, `MISS` and `BYPASS` responses. Cache fills
use nginx locking. All processes, including the cache, run in the same
four-core, 8 GiB group. Test the bypass and cache at equal demand before
trying name updates. The series leaves the heaviest bypass for last.

```sh
python3 tools/benchmarks/run.py edge --list
bun run capacity 1000 300 https-edge-bypass 500 --nginx
bun run capacity 1000 300 https-edge 500 --nginx
bun run capacity 1000 300 https-rename-edge 500 --nginx
```

![At 15,000 riders, origin traffic in the first five seconds fell from 456.14 to 214.41 Mbit/s with a cache and to 101.93 with the rename too. At 20,000, bypassing the cache saturated the link.](edge.svg)

**At 15,000 riders**, all 1,200 guests in each trial received 494,623
bytes apiece beyond their live read. Bypassing the cache sent all 8,400
immutable requests to the origin. With caching, just **seven** went
through. The other 8,393 accounted for **99.92% of immutable bytes**.
Over the first five seconds, the cache saved **241.73 Mbit/s**. Sending
the name change to 14,700 returning riders saved a further **112.48 Mbit/s**,
for **77.7% less origin traffic** in total. Guests still fetched the full
fleet. With the original replacement policy their eleven extra requests
took 15.76 ms at p95 on bypass and 4.88 ms with the cache.

**At 20,000 riders**, the bypass control saturated the same link at
**499.55 Mbit/s**. It stopped after 3.68 s with 512 jobs pending at peak,
21 missed slots and zero HTTP failures. Only 12,064 live reads, 96 GPS
receipts and 242 guest downloads completed. The cached runs each finished
80,000 reads, 600 receipts and all 1,600 guest downloads. Even a full
replacement used only **284.24 Mbit/s** in the first cycle; a negotiated
rename used **136.87**. The cache served 11,193 hits after seven fills.

Across the eight successful runs from 1,000 to 20,000 riders, we checked
**352,000 live reads, 4,800 GPS receipts and 77,440 guest requests**.
Of those extra requests, 40,278 hit the cache, 42 filled it, 8,960
bypassed it and 28,160 went straight to the origin. No CPU throttles,
missed slots or HTTP failures occurred in those eight runs.

This isolates the effect of one cache with a repeated page sample. Real
readers can visit different tiles, negotiate different encodings and hit
different locations. An edge provider may evict files between visits.
Measure byte hits at each location after a release. A cache on the same
host as Bun still sends every asset over the host's internet connection.

### Waiting for a cache fill

At 20,000 riders, p95 for eleven guest requests was 4.54 ms with a full
replacement and 4.46 ms with a rename. The slowest guest in each trial
took **509.91 and 507.77 ms**. When another request is already filling
the same key, [nginx 1.28.3](https://github.com/nginx/nginx/blob/release-1.28.3/src/http/ngx_http_file_cache.c#L443-L455)
can wait 500 ms before checking again. A request can therefore count as
a hit even though the file was still being fetched when it arrived.

Compare the default with `proxy_cache_lock_timeout 25ms` using the
same seven files, a fresh cache each time and a full fleet replacement.
Time each individual cache hit and miss as well as each guest's whole
sequence. Require exactly seven fills. If the origin is still busy at
timeout, a second request can reach it. Check both counts and latency.

```sh
# Only after the smaller cached trials and a full 20,000-rider cache pass:
bun run capacity 1000 300 https-edge-25ms 500 --nginx
python3 tools/benchmarks/run.py lock --list
```

![Two default runs had worst hits of 500.94 and 499.84 ms. With a 25 ms timeout the slowest hits took 26.31 and 25.43 ms. All four trials fetched each immutable file once.](wait.svg)

After a smaller check at 1,000 riders, we ran a pair at 20,000 and
repeated it in reverse order. The slowest **miss** took 6.37 ms.
The slowest **hit** followed the configured wait. The slowest guest's
eleven requests took **503–505 ms** with the default and **30–33 ms**
with the shorter timeout. Guest p95 was 3.48–4.69 ms across all four
trials. The intervention changed the worst wait; it had no consistent
benefit for most guests.

All four runs passed: 320,000 live reads, 2,400 GPS receipts, 6,400
guest downloads and 44,772 hits after 28 fills. First-cycle traffic
stayed between 280 and 286 Mbit/s. Keep this as a local comparison.
Measure the first fetch time for the largest asset over the actual
upstream link before changing a cache's wait policy. A slower origin
may need much longer than 25 ms.

## Budget for a restart

![Estimated full refresh traffic at a 350 Mbit/s budget ranges from 291 to 331 Mbit/s. The corresponding all-origin estimates at a 700 Mbit/s budget are 582 and 656 Mbit/s.](budget.svg)

Use the [planning model](../capacity.md#new-guests-and-static-assets) with
**494,623** guest bytes from this build. The graph uses mature traffic,
immediate Brotli, measured HTTP/2 overhead, 5,000 extra bytes per arrival
and a 6% packet allowance. It reserves 30% of the link before reporting
what remains. Keep the first host trials at **10,000 / 300 or 3,000 / 2,000**
on 500 Mbit/s, and **20,000 / 300 or 6,000 / 2,000** at 1 Gbit/s. These
are separate targets to test on the [intended host](../capacity.md#checks-on-the-intended-host).

At 18,000 / 300, even with 90% of immutable bytes served elsewhere,
only **18.69 Mbit/s** remains in the 350 Mbit/s budget after a full
refresh. Do not count on background compression during a restart.
Measure cache misses, reconnections and [offline downloads](../capacity.md#saving-the-map-offline)
at the same time. Keep live and private responses out of shared caches.

The [calculator](../../tools/benchmarks/bandwidth.py) takes riders,
fleet size and link Mbit/s. `--guests` sets the percentage of polls by
new visitors, `--hits` the percentage of immutable bytes served off
the origin. `--promoted` models every response receiving the smaller
encoding. The calculator covers outbound bytes only.

`minimum_immutable_hit_pct` gives the hit rate needed to fit a full
refresh in the budget, rounded **up** to the next tenth of a percent.
`null` means even serving every immutable file elsewhere is insufficient.
At a 500 Mbit/s link with 2% new arrivals, the estimates are:

| Riders / GPS | No cache, Mbit/s | All immutable bytes cached, Mbit/s | Minimum hit rate for 350 Mbit/s |
| --- | ---: | ---: | ---: |
| 10,000 / 300 | 328.15 | 168.07 | 0% |
| 15,000 / 300 | 492.20 | 252.09 | 59.3% |
| 18,000 / 300 | 590.64 | 302.50 | 83.6% |
| 20,000 / 300 | 656.26 | 336.10 | 95.7% |
| 4,000 / 2,000 | 388.07 | 324.04 | 59.5% |
| 6,000 / 2,000 | 582.00 | 485.96 | Cannot fit |

For 6,000 readers with 2,000 devices, allow a faster link or serve
fewer readers. The full fleet alone accounts for most of the traffic.
For 15,000 readers with 300 devices, a [warm asset cache](../deployment.md#caching-public-assets)
can make the difference. Check a cold release too.

```sh
python3 tools/benchmarks/bandwidth.py 10000 300 500
python3 tools/benchmarks/bandwidth.py 18000 300 500 --hits 90
python3 tools/benchmarks/bandwidth.py 6000 2000 500 --hits 100
python3 tools/benchmarks/bandwidth.py 6000 2000 1000 --guests 3
```

## How to read the evidence

[trials.csv](trials.csv) contains **115 timed trials** in this round.
The **106 passes** delivered **31,690,200 timed live reads and 539,820 GPS
receipts**, plus 5,482,550 initial fleets and 290,064 extra guest requests.
These are totals across separate workloads. The nine failures reached
512 pending jobs and missed **188 scheduled slots** between them. There
were zero HTTP failures. Their partial results are excluded from the
pass totals. The [scheduling experiment](#the-generator-queue) that
failed during warmup has no timed row. [Independent connections](connections.csv)
and the earlier historical charts have their own measurements.

Each row comes from one process group. Durations exclude provisioning,
the initial full wave and any health requests. `reports` counts acknowledged
fixes; `matched` counts devices whose final SQLite timestamp matched the last
acknowledgement. The proxy column names the rider site. `proxy_pct` includes
both sites. `total_pct` is the kernel's group reading, with 100% equal to
one core. `peak_MiB` includes startup. `initial_bytes` and `poll_bytes` are
mean compressed body sizes. `body_Mbps` includes guest bodies the client received.
The `link` columns count encrypted outbound traffic plus a 6% allowance.
`pending` includes jobs waiting in the generator. `missed` counts jobs
never issued and `failed` counts issued jobs that failed a check.
`http_limit` is the generator's simultaneous HTTP request limit.
`new_connections` is blank when the extra nginx counter was disabled.
`initial_reads` and `initial_p95_ms` cover the separate warmup. `get` and
`gps` timings show the median, 95th percentile, 99th percentile and maximum
for completed requests during timing. `guests` counts completed page loads;
`guest_p95_ms` and `guest_max_ms` cover all additional requests for each
guest together, excluding the live read. `immutable_bytes` counts compressed
immutable bytes received.
`cache_hits`, `cache_misses`, `bypasses` and `hit_bytes` are recorded only
when a separate local asset proxy is present. The later `wait` trials also
time the slowest individual hit and miss in `max_hit_ms` and `max_miss_ms`.

The [launcher](../../tools/benchmarks/host.ts) and [driver](../../tools/benchmarks/capacity.ts) have no remote target.
Use the [build and environment instructions](../capacity.md#reproduce-the-experiment),
then work up from small runs. Each command prints one JSON record on
success. Check the exit status, expected counts, SQLite audit, oldest
position, CPU, memory and deadlines before increasing demand.

The [series runner](../../tools/benchmarks/run.py) automates these checks.
Use `--list` to inspect the commands first. Remove it to run each step
sequentially until a guard fails. Add `--steps 1` to run just the first
trial. The runner saves raw logs, JSON when
available and `passed.csv` under `.artifacts/benchmarks/`. Run the minute
and saturation tests only after the smaller controls succeed.
The published table adds a trial label, server version and outcome to the
measurements, including partial rows from failed runs. `f9052ef` is the
previous release. `optimized` groups the successive changes described
above; use the trial labels to distinguish the experiments.

```sh
python3 tools/benchmarks/run.py single --list
python3 tools/benchmarks/run.py shared --list
python3 tools/benchmarks/run.py fleet --list
python3 tools/benchmarks/run.py dense --list
python3 tools/benchmarks/run.py sustained --list
python3 tools/benchmarks/run.py together --list
python3 tools/benchmarks/run.py tls --list
python3 tools/benchmarks/run.py gps --list
python3 tools/benchmarks/run.py streams --list
python3 tools/benchmarks/run.py riders --list
python3 tools/benchmarks/run.py direct --list
python3 tools/benchmarks/run.py edits --list
python3 tools/benchmarks/run.py cache --list
python3 tools/benchmarks/run.py edge --list
python3 tools/benchmarks/run.py lock --list
python3 tools/benchmarks/run.py minute --list
node tools/benchmarks/search.mjs
bun run capacity:replay --refresh
bun run capacity:replay
bun run capacity:replay --receivers
bun run capacity 10 10 https-grpc-preconnect --nginx
bun run capacity 100 100 https-grpc-preconnect --nginx
bun run capacity 1000 1000 https-grpc-preconnect --nginx
bun run capacity 10 300 https-grpc-preconnect
bun run capacity 10 300 https-grpc-preconnect --nginx
bun run capacity:direct
bun run capacity 10 300 https-grpc-preconnect --direct
bun run capacity 100 300 https-grpc-preconnect --nginx
bun run capacity 1000 300 https-grpc-preconnect --nginx
bun run capacity 1000 300 spread
bun run capacity 1000 2000 spread
bun run capacity 1000 300 https-recovery 500
bun run capacity 1000 300 https-recovery 500 --nginx
bun run capacity 1000 300 https-rename 500 --nginx
```

To isolate releases, use the same driver with each release's compiled
server and matching web build. `control` and `edge` used the older growing
arrays. `alloc` repeats the old server with the current timing buffers.
Short tests vary with scheduling, simulated road conditions and traffic
history. A passing run establishes what happened over that window.
