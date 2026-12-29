# One nginx service for riders and GPS

27 December 2026 · [Deployment](../deployment.md#nginx-for-both-sites) ·
[Timed trials](single-proxy.csv) · [Earlier comparisons](iterations.md#rider-https)

**Use nginx for both sites on a standalone host with managed certificates.**
With 2,000 moving trackers and 20,000 rider schedules, the group used
0.52 cores and peaked at 300 MiB. Both were lower than with a separate
Caddy service for GPS. Keep the [Caddy-only option](../deployment.md#caddy-for-both-sites)
where automated certificate management is the priority. When trackers
pay for every byte, check the [extra traffic on the return path](#individual-connections)
before changing the GPS proxy.

**Both configurations reached 34,000 rider reads/s** with 300 moving
trackers and a [lighter test client](#sustained-rider-rates). We chose
one nginx for its lower proxy memory and the CPU savings with larger
fleets. The application binary stayed the same.

The [29 December repeats](../performance.md#bun-toolchain-recheck) hit
the client queue limit at 34,000 reads/s with both builds. The original
measurements below describe the 27 December runs.

The rider site serves HTTPS on 443. A second TLS listener on 8443 requires
a fleet certificate. Only that listener can send hardware reports to the
private JSON and gRPC ports. Aayo checks the individual device token and
assignment on every reading, then acknowledges a successful write after
SQLite commits. There is one Bun process and one SQLite database.

The [earlier comparison](iterations.md#what-if-bun-terminates-tls) changed
rider HTTPS and kept Caddy on GPS. This time the rider side stays on
nginx. Compare `--nginx` (Caddy on GPS) with `--nginx-only` (both listeners
in nginx). Neither configuration sends a request through two proxies in
series. The application and its feed format are unchanged.

## Measurements

The [local setup](../capacity.md#reproduce-the-experiment) used Linux x64,
Bun 1.5.0 AOT, nginx 1.28.3, Caddy 2.11.9 and OpenSSL 3.5.5. The **whole
group**, including the generator, had four CPU equivalents, 8 GiB RAM and
zero swap. A group CPU reading of 100% means one core. Peak memory includes
startup; proxy RSS is a separate sample at the end of timing.

The [49 timed trials](single-proxy.csv) include 46 passes, with
3,841,220 initial fleets, **25,924,880 updates and 181,640 receipts**.
The three failures missed 54 slots in total with zero HTTP failures.
Their partial results are excluded from the totals, as are the separate
socket and fixed-response comparisons.

Each rider got a full fleet in the first five seconds, then an update
every five seconds. Each moving device reported every ten seconds over
a bidirectional gRPC stream, with up to 64 streams per gateway connection.
Riders shared a pool limited to 64 active requests. Each prepared test
made 96 health requests. The JSON check used a cold pool. The measured
connection count includes replacements: at 20,000 / 2,000 the two
minutes opened 71 and 69 connections respectively. These are polling
schedules on loopback. Separate connections have a different cost.

### Start with small fleets

All of these 20-second trials used a single nginx process. Every scheduled
read and report completed. Each stream received an acknowledgement with
the expected timestamp. Each final capture matched the database.

| Riders / GPS | Reads / reports per second | GET / GPS p95 (ms) | Group cores | Peak MiB |
| --- | ---: | ---: | ---: | ---: |
| 10 / 10 | 2 / 1 | 2.05 / 3.73 | 0.010 | 139 |
| 100 / 100 | 20 / 10 | 1.52 / 2.65 | 0.033 | 130 |
| 1,000 / 1,000 | 200 / 100 | 0.98 / 1.18 | 0.137 | 162 |
| 1,000 / 300, HTTPS JSON | 200 / 30 | 1.11 / 1.38 | 0.090 | 140 |
| 20,000 / 2,000 | 4,000 / 200 | 0.69 / 0.77 | 0.536 | 281 |
| 60,000 / 300 | 12,000 / 30 | 0.59 / 1.01 | 0.561 | 168 |
| 120,000 / 300 | 24,000 / 30 | 0.60 / 1.41 | 1.009 | 208 |
| 160,000 / 300 | 32,000 / 30 | 0.69 / 1.45 | 1.312 | 211 |

**Increase one population at a time.** The first three rows below kept
300 devices and used the [shared timer profile](#sustained-rider-rates).
The last three kept 1,000 riders with the original generator. The last
row is the 1,000 / 1,000 trial above. Each ran for 20 seconds with all
scheduled work delivered. With only ten riders the p95 uses 40 reads.

| Riders / GPS | Reads / reports per second | GET / GPS p95 (ms) | Group cores | Peak MiB |
| --- | ---: | ---: | ---: | ---: |
| 10 / 300 | 2 / 30 | 4.69 / 1.90 | 0.042 | 138 |
| 100 / 300 | 20 / 30 | 1.78 / 2.16 | 0.053 | 132 |
| 1,000 / 300 | 200 / 30 | 1.16 / 1.61 | 0.115 | 140 |
| 1,000 / 10 | 200 / 1 | 1.09 / 1.77 | 0.080 | 141 |
| 1,000 / 100 | 200 / 10 | 1.14 / 1.87 | 0.094 | 127 |
| 1,000 / 1,000 | 200 / 100 | 0.98 / 1.18 | 0.137 | 162 |

### Change the GPS proxy

![Using one nginx reduced group peak memory in the four pairs shown. At 10,000 streams CPU fell from 51–53% to 41% of a core. At 300 streams CPU rose from 104% to 111%.](single-proxy.svg)

| Riders / GPS | Time | GPS proxy | Group cores | Peak MiB | Proxy RSS MiB | GET / GPS p95 (ms) | GPS p99 (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 120,000 / 300 | 20 s | Caddy | 1.043 | 225 | 80 | 0.68 / 1.34 | 1.67 |
| 120,000 / 300 | 20 s | nginx | 1.114 | 191 | 28 | 0.65 / 1.39 | 1.70 |
| 20,000 / 2,000 | 60 s | Caddy | 0.615 | 379 | 207 | 0.90 / 1.03 | 1.73 |
| 20,000 / 2,000 | 60 s | nginx | 0.521 | 300 | 67 | 0.82 / 0.79 | 1.24 |
| 1,000 / 10,000 | 20 s | Caddy | 0.533 | 1,243 | 790 | 1.40 / 1.01 | 7.91 |
| 1,000 / 10,000 | 20 s | nginx | 0.410 | 836 | 249 | 0.95 / 0.83 | 8.48 |
| 1,000 / 10,000, repeat | 20 s | Caddy | 0.512 | 1,190 | 763 | 1.17 / 0.95 | 8.74 |
| 1,000 / 10,000, repeat | 20 s | nginx | 0.406 | 841 | 249 | 1.00 / 0.85 | 8.50 |

With 120,000 rider schedules and 300 trackers, each of two builds showed
about **80–81 MiB → 28 MiB** of proxy RSS. On the unchanged application
the whole group peaked at **225 → 191 MiB**, while CPU increased from
1.04 to 1.11 cores. GET p95 fell from 0.68 to 0.65 ms, GPS p95 rose from
1.34 to 1.39 ms. A second 20-second pass with the same nginx-only setup
used 1.01 cores. Small timing differences varied across runs.

At 20,000 riders and 2,000 moving devices, both minutes delivered 240,000
reads and 12,000 receipts. Using one nginx saved **15% group CPU and 21%
peak memory**. At 10,000 streams it saved **23% and 33%** respectively.
The proxy used less memory, but the Bun process now had a separate
upstream socket per stream. At 10,000 streams Bun RSS rose from 215 to
261 MiB. GPS p99 rose 0.57 ms and the slowest report took 28.76 ms,
up from 19.34 ms.

We reversed the order at 10,000 streams. nginx again saved **21% CPU
and 29% peak memory**. This time GPS p99 fell from 8.74 to 8.50 ms
and the maximum fell from 31.20 to 24.06 ms. CPU and memory improved
in both pairs. The slowest reports varied in both directions.

These are gateway tests. Measure file descriptors, actual cellular
reconnects and position age before selecting a fleet size. A single
service also means both sites share a failure and reload boundary. The
[smoke check](../../tools/mtls-smoke.ts) holds a GPS stream open through
rider certificate rotation and rollback and requires a new receipt.

### Individual connections

Repeat the [independent socket procedure](../capacity.md#individual-connections-for-both-riders-and-trackers)
with the same Go clients, one HTTP/2 connection per rider and one
authenticated gRPC stream on a separate TLS connection per tracker.
Each device sends a stationary fix with a new timestamp every ten seconds.
The [recorded totals](connections.csv) include a GPS-only opening window,
then the arrival interval and three more rider cycles. GPS p95 is the
highest of the ten-second windows with riders. The group includes both
clients and the server.

| Riders / GPS | Arrival | GPS proxy | Update p95 / max ms | GPS p95 ms | Peak MiB |
| --- | ---: | --- | ---: | ---: | ---: |
| 1,000 / 300 | 5 s | Caddy | 1.425 / 3.722 | 2.034 | 293 |
| 1,000 / 300 | 5 s | nginx | 1.165 / 2.922 | 1.695 | 291 |
| 10,000 / 300 | 15 s | Caddy | 0.790 / 3.590 | 1.782 | 1,375 |
| 10,000 / 300 | 15 s | nginx | 0.636 / 138.717 | 1.349 | 1,434 |
| 10,000 / 300, repeat | 15 s | nginx | 0.651 / 7.032 | 1.151 | 1,360 |
| 10,000 / 300, repeat | 15 s | Caddy | 0.788 / 86.138 | 1.510 | 1,450 |
| 6,000 / 2,000 | 15 s | Caddy | 1.055 / 12.615 | 1.472 | 1,349 |
| 6,000 / 2,000 | 15 s | nginx | 0.934 / 13.382 | 1.151 | 1,271 |

With each proxy arrangement the four runs delivered 27,000 full
fleets, 26,002 updates during arrival, 81,000 subsequent updates and
11,300 receipts. All devices matched SQLite. No connection was replaced.
The first 10,000-rider run with one nginx included a **138.7 ms** update
despite a p99 of 0.86 ms. We repeated the pair with nginx first. This
time the longest update took 7.0 ms with nginx and 86.1 ms with Caddy.
The direction of the memory difference also reversed. Neither layout
consistently avoided individual stalls.

**Return traffic increased.** On reused connections the client sent
96.63 or 97.44 bytes per fix on average, depending on device ID length.
The client received **80 bytes through nginx and 45 through Caddy** in
each reuse window. These are encrypted bytes including connection control
traffic, excluding packet headers. At one fix per ten seconds, the extra
35 bytes cost 9.07 MB per device over 30 days of continuous reporting,
or 0.056 Mbit/s for 2,000 reporting devices. The [link model](../../tools/benchmarks/bandwidth.ts)
already budgets 116 bytes per reply.

The difference is consistent with a 13-byte HTTP/2 window update in a
separate TLS record. nginx 1.28.3 [streams the request body](https://github.com/nginx/nginx/blob/release-1.28.3/src/http/modules/ngx_http_grpc_module.c#L608-L610)
and [replenishes the receive window](https://github.com/nginx/nginx/blob/release-1.28.3/src/http/v2/ngx_http_v2.c#L4434-L4458).
The byte counters alone cannot identify the frame.

We varied `http2_body_preread_size` on the nginx GPS site: 64, 16 and
128 KiB. Ten independent Go clients each sent three reports at ten-second
intervals per setting. Both reuse windows at every setting averaged
95 bytes sent and **80 received** per report. All 90 captures matched
SQLite. The smaller device IDs explain the slightly shorter requests.
We left the nginx default in place. Keep Caddy on GPS if those 35 extra
bytes matter more than the measured host savings.

### Experiments that did not justify a change

The `offers` build recognized three common `Accept-Encoding` lists
before calling the general parser. At 24,000 GET/s, the Bun process used
27.70% → 28.50% of one core with the split proxies and 29.85% → 29.90%
with nginx alone. We dropped the shortcut. The `631371c` rows use the
original compiled application. All rows share the same deadlines and
512-job admission limit.

At 180,000 riders the shortcut build delivered 720,000 updates in 20 s.
Its minute attempt stopped after **48.36 s** with 1,740,594 reads,
1,451 GPS receipts, 21 missed slots and zero HTTP failures. The queue
reached 512 even though GET p95 was 0.85 ms. At 36,000 requests per
second, 14.2 ms of arrivals can fill an empty queue. The test alone
cannot distinguish scheduling delays in the client, proxy and application.

The unchanged application also passed 20 seconds at **170,000** rider
schedules, then missed 21 slots after **45.86 s** of the minute attempt.
At that point GET p95 was only 0.63 ms, but one read took 16.35 ms.
Both partial runs matched all 300 final capture times. Neither counts
as a completed minute.

Binding the entire group to four performance cores (1, 2, 4, 5) instead
of letting Linux place work under the same 400% quota failed even at
120,000 schedules. The initial wave stopped at 88,617 reads, 512 pending
jobs and 21 misses in 3.72 s. It produced no timed row. We kept normal
CPU placement.

An early fixture read the reserved port after stopping its temporary
listener. Bun had cleared the port to zero, so nginx never started. The
fixture now records the port first. No timed requests were made in that
attempt.

## Sustained rider rates

At 34,000 GET/s the load generator creates over two million requests
per minute. The `reuse` trial built the request headers once per shared
snapshot. In the `deadline` trials, requests issued within a millisecond
also shared the first request's four-second timeout. The last request
can time out up to a millisecond earlier. The [driver](../../tools/benchmarks/capacity.ts)
still schedules each GET independently, checks every response, keeps a
cursor per rider and fails on any missed slot. No application, HTTP
cache, device cadence or queue limit changed.

At 120,000 rider schedules, the 20-second `reuse` and `deadline` trials
peaked at 207 and 169 MiB. At 170,000 the original generator reached
352 pending jobs during 20 s; the revised one reached 224. These are
single observations. We repeated the minute twice with the experimental
driver and twice more with its maintained `-shared` profile.

| Riders / GPS | Run | Timed GETs / receipts | GET / GPS p95 ms | Peak jobs | Group cores | Peak MiB | Initial / steady bodies Mbit/s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 170,000 / 300 | Experimental A | 2,040,000 / 1,800 | 0.70 / 1.43 | 456 | 1.362 | 220 | 1,937 / 789 |
| 170,000 / 300 | Experimental B | 2,040,000 / 1,800 | 0.60 / 1.17 | 367 | 1.237 | 222 | 1,947 / 808 |
| 170,000 / 300 | Maintained A | 2,040,000 / 1,800 | 0.69 / 1.45 | 403 | 1.300 | 253 | 1,956 / 803 |
| 170,000 / 300 | Maintained B | 2,040,000 / 1,800 | 0.64 / 1.40 | 456 | 1.223 | 230 | 1,945 / 802 |

All four minutes used exactly 64 rider connections through one nginx
service. Each first wave delivered 170,000 full fleets. Every timed GET carried an incremental
update. There were no misses, failures or throttled intervals. Every
tracker advanced, all 300 final captures matched SQLite, and `quick_check`
passed each time. The highest observed age of a position was 11.003 s.

**Control: change only the GPS proxy.** We repeated the short trial
and both minutes with the maintained generator, keeping nginx on rider
HTTPS and moving GPS back to Caddy. These are `split170short`, `split170A`
and `split170B` in the CSV. Both minutes passed on 64 rider connections:

| Split run | Timed GETs / receipts | GET / GPS p95 ms | Peak jobs | Group cores | Peak MiB | Initial / steady bodies Mbit/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 2,040,000 / 1,800 | 0.68 / 1.44 | 454 | 1.228 | 247 | 1,968 / 804 |
| B | 2,040,000 / 1,800 | 0.69 / 1.29 | 424 | 1.241 | 248 | 1,947 / 803 |

Across the six minutes the two setups delivered **12,240,000 updates
and 10,800 GPS receipts**. Compared with the [earlier 32,000 GET/s
minutes](iterations.md#did-tls-connections-get-reused), the verified
rate increased **6.25%**. Both reached it with the lighter generator.
With 300 streams, nginx alone used about 28 MiB of proxy RSS versus
81 MiB for the split setup. Whole-group memory and CPU showed no
consistent advantage at this rate.

**36,000 GET/s did not repeat.** The 180,000-rider short trial passed,
as did the first minute with 2,160,000 updates, 1,800 receipts, 441
pending jobs at peak, 1.31 group cores and 234 MiB. The second reached
512 jobs. It ran the full minute and missed **12 reads**, despite a
GET p95 of 0.65 ms. Of 2,159,988 completed reads, 12 needed full fleets.
All 1,800 GPS reports arrived and all 300 final capture times matched.
Both attempts appear in the [minute chart](minutes.svg).
The earlier [40,000 GET/s result](iterations.md#did-tls-connections-get-reused)
remains a single 20-second pass.

### With 2,000 moving trackers

Hold the GPS rate at 200 reports/s. After the 20,000-rider minute,
increase to 30,000 and 40,000 riders. Use one nginx service with the
original generator, 64 active requests and a fresh process group each
time. Every reading received a matching receipt. All 2,000 final
timestamps matched SQLite in each run. Every returning rider got a delta.

| Riders | Duration | Reads / receipts | GET / GPS p95 ms | Peak jobs | Group cores | Peak MiB | Initial / steady bodies Mbit/s |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 30,000 | 20 s | 120,000 / 4,000 | 0.72 / 0.80 | 81 | 0.644 | 288 | 2,058 / 791 |
| 40,000 | 20 s | 160,000 / 4,000 | 0.70 / 0.83 | 122 | 0.769 | 299 | 2,743 / 1,047 |
| 40,000 | 60 s A | 480,000 / 12,000 | 0.73 / 0.83 | 120 | 0.755 | 322 | 2,761 / 1,066 |
| 40,000 | 60 s B | 480,000 / 12,000 | 0.73 / 0.86 | 122 | 0.787 | 314 | 2,762 / 1,065 |

The two minutes delivered **8,000 reads/s**, double the previous test
at this fleet size. We increased the offered load; the earlier runs did
not establish a maximum. Even without guest assets or packet overhead,
steady traffic exceeded 1 Gbit/s. For a 1 Gbit/s host, start the
[field test](../capacity.md#allow-for-a-full-refresh) at 6,000 riders
with this fleet and measure recovery and new arrivals.

## Bun and Go serving the same bytes

To isolate the cost of returning a prepared update, generate a synthetic
300-vehicle fleet. Advance half the vehicles every five seconds for five
minutes. Keep one base, apply the next half-fleet of reports and verify
that the delta reconstructs the full snapshot exactly. The test frame
was 9,389 JSON bytes, or **2,829 bytes** after Brotli compression.

Serve that fixed frame from two small loopback handlers: `Bun.serve`
compiled with Bun 1.5.0 and `net/http` built with Go 1.27.4
(`GOMAXPROCS=4`). Both check the method, path, base and encoding offer
and return the same response headers. Use the same nginx rider template,
64 active requests, 96 preparation requests, three seconds of warmup and
20 seconds of timing. Exercise a missing base first. Check the length,
ETag and every compressed byte on each success. Keep the same group
limits, absolute deadlines and 512-job cap as the live experiment.

The first Bun attempt at 32,000 GET/s missed 21 slots after 108,089
completed reads. At 24,000 GET/s Bun completed 480,000 reads, but the
Go attempt missed 21 slots after 137,736 reads. Neither rate yielded a
complete matched pair. There were no bad responses in those attempts.

At **12,000 GET/s** we ran the pair twice in opposite orders. Each trial
completed 240,000 reads on 64 connections with no misses, errors or
throttling. The handler's RSS is its final resident memory. Group peak
is the cgroup high-water mark at the end of timing.

| Order | Handler | GET p95 / max ms | Handler cores | Handler RSS MiB | Group cores | Peak MiB | Peak jobs |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Bun | 0.74 / 3.11 | 0.120 | 23.21 | 0.533 | 67.64 | 39 |
| 2 | Go | 0.63 / 3.90 | 0.307 | 14.71 | 0.768 | 60.64 | 59 |
| 3 | Go | 0.61 / 4.29 | 0.307 | 14.46 | 0.768 | 61.42 | 63 |
| 4 | Bun | 0.53 / 1.61 | 0.117 | 23.21 | 0.526 | 61.40 | 27 |

Go saved about **9 MiB** of handler RSS. Bun used about **61% less
handler CPU**. The lower p95 changed hands when the order reversed.

**Rerun from the maintained sources.** The new frame differed only in
the randomly generated `base` cursor after decompression. It was 9,389
JSON bytes and 2,877 Brotli bytes, identical for both implementations.
Each of four fresh processes again completed 240,000 timed reads on
64 connections. The measured CPU and RSS trade-off held: Bun used
**64% less handler CPU** on average; Go saved **about 12 MiB** of RSS.

| Order | Handler | GET p95 / max ms | Handler cores | Handler RSS MiB | Group cores | Peak MiB | Peak jobs |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Bun | 0.62 / 5.01 | 0.1235 | 26.48 | 0.519 | 63.39 | 88 |
| 2 | Go | 0.75 / 3.17 | 0.3425 | 14.77 | 0.827 | 65.50 | 42 |
| 3 | Go | 0.76 / 3.40 | 0.3465 | 14.63 | 0.829 | 65.18 | 39 |
| 4 | Bun | 0.66 / 1.92 | 0.1235 | 26.20 | 0.524 | 60.03 | 35 |

This experiment excludes Hono, the writer, GPS, prediction, changing
frames and compression work. It cannot tell us what a full Go port would
cost. The [tracker comparison](../capacity.md#bun-and-go-gps-senders)
measures a different role for Go.

To reproduce the matched pair, use the same fresh [replay](../../tools/benchmarks/replay.ts)
for both [Bun](../../tools/benchmarks/fixed/bun.ts) and [Go](../../tools/benchmarks/fixed/go.go).
The [driver](../../tools/benchmarks/fixed/run.ts) reads the fixture from
`.artifacts/capacity/<UTC date>/frame.json`. Generate it again if the UTC
date changes. Random feed cursors can change the compressed size between
fixtures. Both handlers must serve exactly the prepared bytes. The
driver prints the warmup and timed reports on separate lines.

```sh
bun compile tools/benchmarks/fixed/bun.ts --outfile dist/fixed-bun
go build -o dist/fixed-go tools/benchmarks/fixed/go.go
bun run capacity:replay --frame
bun tools/benchmarks/fixed/run.ts bun
bun tools/benchmarks/fixed/run.ts go
# If both passed, repeat in reverse order.
```

## Repeat on loopback

Build from a trusted checkout using the [prerequisites](../capacity.md#reproduce-the-experiment).
Use nginx with HTTP/2 and gRPC support and OpenSSL. The [independent gRPC
test](../deployment.md#enable-grpc-for-trackers) also needs Python with
`grpcio-tools`. Caddy is required only for the
comparison runs that use it. Use one job at a time.

```sh
bun run build:all
bun run smoke:mtls --nginx-only
bun run smoke:grpc --nginx-only
bun tools/benchmarks/run.ts single --list
AAYO_NGINX_POOL=64 bun tools/benchmarks/run.ts single --steps 3
```

Inspect the saved reports before increasing demand. The full `single`
series runs the eight cases in the first table. For a matched pair,
repeat a passing step with the final flag changed to `--nginx`. For
example, after the smaller steps:

```sh
AAYO_NGINX_POOL=64 bun run capacity 120000 300 https-grpc-preconnect --nginx
AAYO_NGINX_POOL=64 bun run capacity 120000 300 https-grpc-preconnect --nginx-only
```

The `fleet` series keeps 1,000 readers and varies the number of moving
trackers from 10 to 10,000. The `dense` series holds 2,000 trackers and
varies the number of readers. Both start a fresh temporary service per
run. Check the open file limits for the [upstream connections](../deployment.md#nginx-for-both-sites)
before scaling up. Omit `--list` to run the series, using
`AAYO_NGINX_POOL=64`. Only run a minute after the same short test passes.

```sh
bun tools/benchmarks/run.ts fleet --list
bun tools/benchmarks/run.ts dense --list
AAYO_NGINX_POOL=64 bun run capacity 20000 2000 https-grpc-preconnect-minute --nginx-only
```

The `shared` series uses the lower-allocation generator with 300 moving
trackers. The original trials used a separate copy of the driver; the
maintained profile adds `-shared` before the optional `-minute` suffix.
After the short steps pass, repeat the minute in fresh processes.

```sh
bun tools/benchmarks/run.ts shared --list
AAYO_NGINX_POOL=64 bun tools/benchmarks/run.ts shared --steps 3
bun tools/benchmarks/run.ts sustained --list
# Only after the shared and dense ramps pass:
AAYO_NGINX_POOL=64 bun tools/benchmarks/run.ts sustained
```

`sustained` runs the short trial and both minutes for 170,000 / 300,
then does the same for 40,000 / 2,000. The runner saves each response
and log before checking the result. This series requires `AAYO_NGINX_POOL=64`
and stops if a trial uses a different number of rider connections.
To repeat the split control, take the first three commands printed by
`sustained --list`, keep `AAYO_NGINX_POOL=64` and change only the final
flag to `--nginx`. Inspect the counts and timing guards after each trial.

The [CSV](single-proxy.csv) uses the [same units](iterations.md#how-to-read-the-evidence)
as the earlier table. `nginx` denotes the split trial, `nginx-only`
denotes both sites on nginx. `oldest_ms` is the maximum age of a position
seen by a rider, and `proxy_RSS_KiB` sums the proxy processes' final resident
memory. A `missed` row is incomplete. Stop on a failed guard. Keep
the [host acceptance targets](../capacity.md#allow-for-a-full-refresh)
separate from these local rates.
