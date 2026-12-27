# Capacity on four CPU cores

26–27 December 2026 · Linux x64, Bun 1.5.0 AOT, React, Hono and SQLite.
The [first round](performance.md#riders-and-gps-devices) covers connection
reuse, SSE, page sizes, map frames and the original incremental format.

[**Charts and worked examples**](benchmarks/README.md) ·
[One nginx service](benchmarks/nginx.md) · [Earlier comparisons](benchmarks/iterations.md) ·
[Run a trial](#reproduce-the-experiment) ·
[Latency](#where-each-millisecond-went) ·
[More devices](#increasing-gps-independently) ·
[GPS connections](#mutual-tls-and-connection-reuse) ·
[gRPC vs JSON](#gps-over-grpc-or-json) ·
[Bun and Go senders on interrupted connections](#bun-and-go-gps-senders) ·
[gRPC with riders](#riders-and-a-streaming-gps-gateway) ·
[Separate rider and GPS connections](#individual-connections-for-both-riders-and-trackers) ·
[Combined load](#increasing-riders-and-gps-together) ·
[Encoding](#lossless-feed-experiments) ·
[Phone emulation](#refreshing-a-visible-map) ·
[SQLite](#what-writes-to-sqlite) ·
[Bandwidth](#from-a-refresh-to-a-link-budget) ·
[Offline saves](#saving-the-map-offline) ·
[Recovery](#fleet-edits-during-guest-arrivals) ·
[Link limits](#limiting-outbound-traffic) ·
[Static caching](#serving-immutable-assets-elsewhere) ·
[Hosting and cost](#hosting-assumptions)

## Sizing a service

Start with one compiled service, [nginx for both sites](deployment.md#nginx-for-both-sites)
and one local SQLite file. Keep
five-second visible-tab refreshes and individually staggered ten-second
GPS reports. Four CPU equivalents and 8 GiB sufficed for the following
local checks. The link budget uses measured payloads, a 2% new guest
mix and a 30% reserve. A [rate-limited loopback test](#limiting-outbound-traffic)
exercised each proposed target. No traffic was sent to a cloud instance.

| Question | Result | What to allow for |
| --- | --- | --- |
| Which process used the most CPU? | At 24,000 GET/s with 300 moving GPS streams, [changing the rider TLS endpoint](benchmarks/iterations.md#what-if-bun-terminates-tls) cut group use from 2.52 cores with Caddy to 1.03 with nginx and 0.72 with direct Bun TLS. | All three runs include the generator. Direct TLS lacks the proxy's rider logs and reload procedure. |
| How much polling could the service sustain for [one minute](benchmarks/nginx.md#sustained-rider-rates)? | 34,000 GET/s with 300 GPS four times through one nginx and twice with Caddy on GPS; [8,000 GET/s with 2,000 GPS](benchmarks/nginx.md#with-2000-moving-trackers) twice | Clients shared connections. Each rider requested an update every five seconds. |
| What was the [highest short polling rate](benchmarks/iterations.md#did-tls-connections-get-reused)? | 40,000 GET/s and 30 GPS reports/s for 20 seconds with 64 rider connections | Only three of 512 queue slots remained at peak. Initial fleet bodies needed 2.31 Gbit/s. |
| How many separate HTTP/2 connections were exercised during a [fleet edit](#an-edit-with-riders-connected)? | 20,000 with 300 GPS and 6,000 with 2,000 GPS on four CPU equivalents | Includes client memory and CPU. After brief throttling, a five-core comparison reached 25,000 connections with 300 GPS. |
| What if [every rider and tracker has its own connection](#individual-connections-for-both-riders-and-trackers)? | 10,000 riders with 300 gRPC trackers; 6,000 with 2,000; 1,000 with 5,000 | Three update cycles after arrival. Each tracker reported a stationary position with a new capture time. |
| What consumes the link? | [Warm HTTP/2](#from-a-refresh-to-a-link-budget) needs about 5.67 or 29.42 Mbit/s per 1,000 riders at those fleet sizes. | Include new guests, telemetry acknowledgements, headers, retransmits, offline downloads and full responses. |
| What happens when a fleet is edited or the service restarts? | [Full reads](#allow-for-a-full-refresh) can briefly need almost three times as much bandwidth. Returning clients can now [apply a same-route rename](benchmarks/iterations.md#when-a-vehicle-changes-its-name) incrementally. | Size for the required recovery time and test mass reconnects. |
| How much can one writer handle? | [5,000 accepted fixes/s](benchmarks/iterations.md#the-gps-writer-and-the-map) with 1,000 readers for 20 seconds after a full warmup. Incremental frame assembly cut GPS p95 from 39.72 to 14.38 ms. | The first fleet still costs a full query. Check sync latency on the actual disk. |
| What does the tracker exchange? | With a fixed window in Go: [142 bytes per fix and receipt through Caddy](#flow-control-on-a-dedicated-tracker), [177 through nginx](benchmarks/nginx.md#individual-connections). The earlier default stream and JSON used 233 and 345 through Caddy. | Reused TLS connections. Streaming cost more memory. Check the modem and client library. |
| Should the server move to Go? | [Keep the Bun server](architecture.md#where-go-fits). In the [fixed-response test](benchmarks/nginx.md#bun-and-go-serving-the-same-bytes), Go used less handler RAM, Bun less CPU. | The [sender comparison](#bun-and-go-gps-senders) varies the client. A full Go backend remains unmeasured. |
| What about rendering? | [Emulated phone](#refreshing-a-visible-map) median refresh at 2,000 devices: 367 → 179 ms. [Stop boards](performance.md#visible-map-updates) avoid unrelated forecasts. | Measure real phones on the intended network. A large server-side stress fleet can overwhelm a handset. |

Treat link, [open connections](#separate-http2-connections), request
rate, device freshness and phone rendering as separate limits. For a
pilot, measure all five during the busiest hour. Start the production
trial below the smallest applicable limit and hold back room to recover
from an outage. More RAM would not increase the available link speed.

For a first [host acceptance test](#allow-for-a-full-refresh) with
[uncached arrivals](#new-guests-and-static-assets) and all files coming
from the same origin, approach **10,000 active riders with 300 devices**
or **3,000 with 2,000 devices** on a 500 Mbit/s link. On 1 Gbit/s,
approach **20,000 or 6,000** respectively. These targets allow for a
full fleet refresh, subject to the assumptions below. Budget separately
for [offline saves](#saving-the-map-offline) and verify on the actual host.
The much higher warm polling rates assume riders keep their cursors.
Public browsing needs no login. The separate [signed-in session
limit](#what-writes-to-sqlite) is 4,096, including operators.

The first place to increase capacity is the static file path. At 500 Mbit/s
with 15,000 riders and 300 devices, [modelling 90% cache hits](benchmarks/iterations.md#what-buys-the-most-headroom)
on immutable files cut first-cycle origin traffic from 456 to 238 Mbit/s
with nginx. Sending the rename as an update brought it to 124 Mbit/s.
In a [separate trial with an empty nginx cache](benchmarks/iterations.md#an-empty-nginx-cache),
each guest fetched the full page. Seven fills served all 1,200 guests,
giving 99.92% immutable byte hits. The same three rates were **456, 214
and 102 Mbit/s**. This is a best case for repeated identical assets.
Measure cache hits by bytes and test a cold rollout before raising the target.
If the cache sustains 90% hits by immutable bytes, try **18,000 riders
with 300 devices** or **4,000 with 2,000 devices** at 500 Mbit/s. Both
passed twice locally. One additional full offline save per second can
use more than the remaining recovery budget at either point.

### What ran inside the 8 GiB limit?

The [live server](../backend/src/server.ts) ran **without a simulator**.
The [test driver](../tools/benchmarks/capacity.ts) generated the movements, sent each
fix by authenticated `POST /api/telemetry` or, in the gRPC profiles,
over `Track`, scheduled the rider GETs and checked the replies.
All of that client work shared the limit
with the server, SQLite, the file cache and any [TLS proxies](benchmarks/iterations.md#rider-https). The
separate `aayo-gps` executable is used in [practice](simulation.md#shared-local-service)
and the [worker load test](service.md#standalone-gps-worker).

Here is the measured CPU split for [JSON](#a-minute-of-uninterrupted-updates)
and the [streaming GPS gateway](#riders-and-a-streaming-gps-gateway)
with compact initial fleets. Each CPU column is the average number
of cores during the timed minute. The last column includes startup.

| Rider feeds / GPS | GPS method | Bun + SQLite | Proxies | Test driver | Whole group, peak MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| 120,000 / 300 | JSON | 0.26 | 1.81 | 0.44 | 214 |
| 120,000 / 300 | Track, rider pool prepared | 0.29 | 1.78 | 0.48 | 292 |
| 60,000 / 300 | [Track, prepared pool, nginx for riders](benchmarks/iterations.md#the-generator-queue) | 0.17 | 0.19 | 0.22 | 208 |
| 120,000 / 300 | [Track, prepared pool, nginx for riders](benchmarks/iterations.md#the-generator-queue) | 0.27 | 0.33 | 0.42 | 272 |
| 120,000 / 300 | [Track, nginx, 64 active requests in the generator](benchmarks/iterations.md#did-tls-connections-get-reused) | 0.25 | 0.31 | 0.39 | 257 |
| 160,000 / 300 | [Track, nginx, 64 active requests in the generator](benchmarks/iterations.md#did-tls-connections-get-reused) | 0.33 | 0.40 | 0.51 | 305 |
| 170,000 / 300 | [Track, one nginx, 64 active requests with shared timers](benchmarks/nginx.md#sustained-rider-rates) | 0.37 | 0.46 | 0.54 | 220 |
| 120,000 / 300 | [Track, prepared pool, direct Bun TLS for riders](benchmarks/iterations.md#the-generator-queue) | 0.34 | 0.01 | 0.42 | 247 |
| 160,000 / 300 | [Track, prepared pool, direct Bun TLS for riders](benchmarks/iterations.md#did-tls-connections-get-reused) | 0.43 | 0.01 | 0.53 | 287 |
| 20,000 / 2,000 | JSON | 0.14 | 0.64 | 0.24 | 145 |
| 20,000 / 2,000 | Track | 0.18 | 0.69 | 0.28 | 540 |
| 20,000 / 2,000 | [Track, prepared pool, nginx for riders](benchmarks/iterations.md#the-gps-writer-and-the-map) | 0.16 | 0.22 | 0.22 | 383 |
| 20,000 / 2,000 | [Track, one nginx, 64 active requests](benchmarks/nginx.md#change-the-gps-proxy) | 0.15 | 0.16 | 0.21 | 300 |
| 40,000 / 2,000 | [Track, one nginx, 64 active requests](benchmarks/nginx.md#with-2000-moving-trackers) | 0.18 | 0.26 | 0.32 | 322 |

The GPS proxy was Caddy except in the rows marked “one nginx”.
Where the rider proxy is unspecified, it was also Caddy. The table shows completed
minutes. With the usual 96-request limit, direct Bun TLS passed twice
at 120,000 / 300 and once at 160,000 / 300. An nginx repeat at 120,000
reached 512 jobs after 18.38 s and missed 21 slots. Both nginx minutes
at 60,000 / 300 passed.
With the generator limited to 64 active HTTP requests, two nginx minutes
passed at each of 120,000 / 300 and 160,000 / 300. Their timed bodies
needed 552–564 and 744–745 Mbit/s respectively. The table shows the
first successful run for each configuration.
For example, the service and proxy used **2.07 cores** in the first
case. The driver's 0.44 cores include both readers and senders. There is
no separate measurement of GPS generation alone. On a live VM the
devices do that work. Budget for their individual sockets, reconnects,
certificate checks and retries. The tests used shared connections and
per-device tokens. JSON used server-authenticated TLS and groups of
uploads. `Track` used mutual TLS and individually staggered uploads.
The [matched transport tests](#gps-over-grpc-or-json) compare the
protocols with identical client authentication and connection counts.

The [gRPC trials](#riders-and-a-streaming-gps-gateway) kept the same
resource limits. They measured moving vehicles behind a gateway and
[individual TLS connections](#individual-connections-for-both-riders-and-trackers)
with fixed positions. The early rider trials used ordinary JSON on
first load, then incremental reads. The current browser also requests
[compact full responses](#a-smaller-full-fleet).
`full` in the driver is the original JSON control. The
[hosting model](#hosting-assumptions) includes compute and transfer costs.

## Reproduce the experiment

Use a quiet Linux host with cgroup v2 and a delegated systemd user manager.
Build the server and site together. Use a fresh process **for each row**.
No command takes a target URL, contacts the practice server or reads an
existing database. Stop with `systemctl --user stop aayo-capacity.service`.

```sh
bun install --frozen-lockfile
bun run build
bun run build:server
bun run build:worker
bun run capacity 10 0
bun run capacity 10 300
bun run capacity 10 300 spread
bun run capacity 100 300
bun run capacity:replay
bun run capacity:replay --receivers
bun run capacity:replay --checkpoints
bun run capacity:replay --refresh
node tools/benchmarks/search.mjs
bun run capacity 1000 300
bun run capacity 1000 300 browser
bun run capacity 1000 300 mixed
bun run capacity 1000 300 phones
bun run capacity 1000 300 full
bun run capacity 1000 300 minute
```

`--refresh` advances one tenth of each fleet per second and compares
the public frame with the full ordered SQL query. It alternates execution
order and excludes the first five frames from timings. The default replay
and `--receivers` also encode each mature compact fleet and delta at
Brotli quality 11, verify the decoded bytes and report job submission
and completion times (`*EnqueueUs` and `*Us`). These are isolated timings.
The Node 24 command tests bilingual ranking separately from browser layout.
To repeat a complete series, start with `python3 tools/benchmarks/run.py together --list`.
The [series runner](benchmarks/iterations.md#how-to-read-the-evidence)
can check the counts and limits after each step and keep a local CSV.

For HTTPS put OpenSSL and the selected proxy on `PATH`. The default
comparisons used Caddy 2.11.9. Add `https` or `https-minute` as the profile:

```sh
bun run capacity 10 300 https
bun run capacity 100 300 https
bun run capacity 1000 300 https
bun run capacity 1000 300 https-mixed
bun run capacity 1000 300 https-minute
bun run capacity 10 300 https-mtls
bun run capacity 10 300 https-grpc
bun run capacity 10 300 https-grpc-preconnect
bun run capacity 10 300 https-grpc-preconnect --nginx
bun run capacity 1000 300 https-preconnect
bun run capacity 1000 300 https-recovery
bun run capacity 1000 300 https-recovery 500
bun run capacity 1000 300 https-rename 500 --nginx
bun run capacity 1000 300 https-rename-offload 500 --nginx
bun run capacity 1000 300 https-edge-bypass 500 --nginx
bun run capacity 1000 300 https-edge 500 --nginx
bun run capacity 1000 300 https-rename-edge 500 --nginx
bun run capacity 1000 300 https-recovery 1000
bun run capacity 1000 300 https-offload 500
bun run capacity 2500 300 https-resident
bun run capacity 2500 300 https-resident-minute
```

By default the [proxy fixture](../tools/benchmarks/tls.ts) uses the repository's
[Caddyfile](../deploy/Caddyfile), replacing the site and upstream with
ephemeral loopback ports. It disables the admin API, persistent config
and automatic certificate management. A temporary certificate covers
127.0.0.1. Only the trial client trusts it. Setup goes straight to the
disposable server; timed requests and warmup go through Caddy. These
profiles use the browser encoding list. Access logs are formatted and
discarded. Allow for production log collection separately.

The optional final `--nginx` flag requires nginx with HTTP/2 on `PATH`
(tested with 1.28.3). It replaces only the rider site with a
[single-process loopback proxy](../tools/benchmarks/nginx.ts). The hardware
profiles still use Caddy for mTLS, so `proxyPct` and `proxyRssKiB` sum both
processes in that configuration. This isolates the cost of the two proxy
configurations, including their logging and connection policies. Neither
fixture provisions production certificates. See the [matched controls](benchmarks/iterations.md#rider-https).

Use `--nginx-only` with a managed GPS profile (`https-mtls` or
`https-grpc`, including their variants) to put both sites in **one**
nginx process. This requires OpenSSL and nginx with HTTP/2 and gRPC
support. The [GPS template](../deploy/nginx.gps.conf) uses its own
loopback port and a disposable client trust bundle. Timed GPS reports
still require a certificate and a per-device token. The fixture allows
16,384 nginx connections because `grpc_pass` opens an upstream socket
per active device stream. The generator's admission limit stays at 512.

```sh
bun run capacity 10 10 https-grpc-preconnect --nginx-only
bun run capacity 100 100 https-grpc-preconnect --nginx-only
bun run capacity 1000 1000 https-grpc-preconnect --nginx-only
bun run capacity 1000 300 https-mtls --nginx-only
python3 tools/benchmarks/run.py single --list
AAYO_NGINX_POOL=64 python3 tools/benchmarks/run.py single --steps 3
```

To count rider connections, prefix an nginx trial with `AAYO_NGINX_POOL=96`
or `AAYO_NGINX_POOL=64`. This selects the generator's HTTP concurrency
limit (`httpLimit`). The [connection test](benchmarks/iterations.md#did-tls-connections-get-reused)
counts the first request on each connection (`newConnections`), including
startup. It writes one digit per connection to a disposable local log.
The 512-job limit, deadlines, GPS gateway and 96 preparatory health requests
in `preconnect` stay the same. Without the variable the limit is 96 and
the extra logging is off.

For [high-rate rider tests](benchmarks/nginx.md#sustained-rider-rates),
`https-grpc-preconnect-shared` and `https-grpc-preconnect-shared-minute`
also reuse request headers per snapshot and share the earliest four-second
timeout across GETs started within 1 ms. This changes only the load
generator. Polls still use their own cursor and download a separate
response. Start at `AAYO_NGINX_POOL=64 python3 tools/benchmarks/run.py shared --steps 1`.

The [asset cache comparison](benchmarks/iterations.md#an-empty-nginx-cache)
requires `--nginx` and a link limit. It starts a second local nginx process
for the guest's public immutable files. `https-edge-bypass` forwards every
asset request over the limited link. `https-edge` uses an initially empty
cache. `https-rename-edge` adds the name update for returning riders.
`https-edge-25ms` changes only the [wait for a cache fill](benchmarks/iterations.md#waiting-for-a-cache-fill)
relative to `https-edge`.
`proxyPct` and `proxyRssKiB` include both nginx processes. The 90% hit
scenario (`https-offload`) remains a separate model.

For a direct TLS control, compile the [loopback-only test entry point](../tools/benchmarks/direct.ts)
from the same checkout. It reuses the application startup code and serves
the rider site with a disposable verified certificate. The normal CLI
does not expose this option. GPS traffic still goes through Caddy in
hardware profiles. `proxyPct` then measures just the GPS site.

```sh
bun run capacity:direct
bun run capacity 10 300 https-grpc-preconnect --direct
```

`https-mtls` and `https-grpc` add the hardware site. Both use a separate
temporary gateway certificate, an individual token for each device and
evenly staggered captures. Riders still poll the main HTTPS site every
five seconds. `https-mtls` sends JSON to the private HTTPS site.
`https-grpc` uses the [staging gateway](../backend/src/gps-client.ts) with
one bidirectional stream per device. It counts a report only after an
`ACCEPTED` receipt with the expected timestamp. `bytesPerUpload` is null
for this profile because the JSON byte count is inapplicable. Append
`-minute` to either name for a 60-second timed interval. Neither profile
applies a link cap or measures independent modem connections.
`https-grpc-preconnect` and `https-grpc-preconnect-minute` repeat the
streaming trials after preparing the rider connection pool with health
requests. Both still request a full initial fleet once per rider.

The two HTTPS `resident` profiles isolate the ongoing rate from a mass restart.
They seed at most 1,000 full reads across five seconds and give riders in
each adjacent time slot the same initial frame. All measured reads remain
independent, with the usual cursor checks. Compare to plain `https`,
which downloads one full initial fleet **per rider** in those five seconds.
The gap between the two shows the cost of concentrated arrivals. Neither
of these workloads includes all the page assets. Use `mixed` for that.
To keep the entire initial wave but exercise the TLS pool first, use
`https-preconnect`. It issues 96 verified `/healthz` requests together
as `preconnectMs`, before any live GET. These requests do not necessarily
create 96 sockets. See the [independent HTTP/2 test](#separate-http2-connections)
for a connection count.

For dense-fleet tests `spread-resident` isolates the first full fleet
instead. It makes one complete GET, reports that as `initialReadMs`,
shares its cursor and waits 1.01 seconds before starting the usual
five-second warmup with individually staggered GPS uploads.

The [launcher](../tools/benchmarks/host.ts) uses one named transient service.
The whole job, including the load generator, runs with **8 GiB maximum,
6 GiB memory.high, no swap, four CPU equivalents, 256 tasks, nice 10 and
a 120-second deadline**. It asks for I/O weight 10 where supported. It
checks the kernel limits and requires over 12 GiB of available host memory.
A quota permits scheduling across the host's CPUs; it does not reserve four
physical cores. The test host was a Core Ultra 7 270K Plus with ext4 on NVMe.
This is a local budget for comparison with a VM. A cloud volume, competing
tenants, processor generation and a real network can change the results.
The launcher deliberately refuses a host with only 8 GiB installed. Keep
the spare host memory outside the test group. For a VM acceptance test
use separate generators on a private staging network; the local driver
only accepts loopback and builds its own database.

The [driver](../tools/benchmarks/capacity.ts) uses the compiled live service on
loopback. Operator sign-in and provisioning, the first accepted report from
every device, and five seconds of warmup precede timing. Each steady
20-second trial requests four updates per rider and two new fixes per
device. `minute` extends measurement to 60 seconds. Rider slots are evenly
spaced; each rider has a cursor. The HTTP client shares connections. Treat
the count as **active five-second polling rates**, not independent physical
phones, sign-ins or open sockets. The sampler checks every HTTP length,
decodes each distinct ETag once, verifies freshness and compares every
sender's last acknowledgement to the final SQLite row. Invalid reports,
outages and rollback have separate [tests](../backend/test/telemetry.test.ts).

- Use `steady` (default) for gzip; `browser` advertises gzip, deflate,
  Brotli and Zstandard. `full` sends neither `Aayo-Base` nor `Aayo-Full`.
  All other profiles use the web decoder and opt into compact full fleets.
  `mixed` and `https-mixed` replace roughly one in 50 refreshes with a
  new guest and fetch a defined asset sample. The latter uses the proxy
  and browser encodings for both the live feed and the assets.
  `arrivals.extraBytes` excludes the live GET; `immutableBytes` is the
  subset served with an immutable cache policy.
  `https-recovery` uses the legacy headers and adds an authenticated vehicle rename immediately after
  warmup, before the timer starts. It checks for the new name in every
  distinct full response in the first cycle and requires updates for
  returning readers in the other three. `recovery.bytes` includes the
  live response and all extra resources for slots in the first five
  seconds, including any that finish after that interval.
  `https-offload` repeats the edit with nine of every ten arriving guests
  getting immutable assets elsewhere. It measures only requests reaching
  the origin. `https-rename` and `https-rename-offload` repeat the same
  tests with `Aayo-Delta: names-v1`. The driver requires the new name in
  every distinct first-cycle response, a delta for each returning rider
  and a compact full fleet for each new guest. `recovery.namePatches`
  counts the returning readers in the first cycle. A `500` or `1000`
  before the proxy flag on any edit profile enables a
  [shared outbound limit](#limiting-outbound-traffic) in Mbit/s.
  This is required for the separate asset proxy and optional otherwise.
  `phones` doubles GPS frequency. `spread` distributes reports individually
  instead of 50 groups per ten seconds. These variants change one factor.
- Raw JSON gives p50, p95, p99 and maximum in ms. Read latency includes
  downloading the body; upload latency includes generating the fix and checking the
  acknowledgement. `firstSeenMs` measures the first completed read of each
  ETag, `sharedMs` the repeats. Concurrent arrivals can wait for the same
  rebuild. `warmupMs` includes the initial full fleets in the regular
  profiles; `bytesPerWarmupRead` is their average compressed size.
  The sampler preallocates timing arrays for polls, shared reads and
  dispatch. It sorts only the measured samples. `brotli.saved` counts
  body bytes avoided on smaller responses after the client has seen
  **both** sizes for the same weak ETag. It verifies the second size
  against the tag after decompression. `brotli.reads` counts those
  smaller responses. `warmupSaved` and `warmupReads` cover startup only.
  `dispatchLagMs` measures lateness **before** issue. It is separate
  from response time. `deltas` counts responses with a usable base.
  With an active stable fleet expect `deltas` to equal `pollMs.count`
  minus new arrivals, or zero for `full`. In `https-recovery` and
  `https-offload`, subtract all first-cycle readers plus later arrivals.
  The two `https-rename` variants subtract just the new arrivals.
  Check this before comparing sizes.
- `cpuPct`, `driverPct` and `proxyPct` are per-process CPU (100 = one core).
  `groupPct` is the whole cgroup during measurement. `warmupGroupPct`
  and `warmupThrottles` separate CPU pressure during the initial wave
  in the latest driver. `rssKiB`, `driverRssKiB` and `proxyRssKiB` are
  end-of-window RSS for the server, test client and proxy. Shared
  pages can appear in several processes. Use the group measurement:
  `peakMiB` includes startup and all clients. `bodyMbps` counts response
  bodies for live reads and guest assets, in decimal megabits per second.
  `writeChars` is Linux `wchar`; `writeBytes` is kernel write accounting.
  Neither is a physical wear measurement.
- The driver stops on excessive errors or missed slots and fails on **any**
  error, miss, missing update, age ≥18 s, failed `quick_check` or timestamp
  mismatch. The outer experiment stopped for investigation above 3,000 MiB
  peak, 325% group CPU, any measured throttling, GET/POST p95 above
  60/100 ms, or dispatch p95 above 15 ms. The early ramps checked CPU
  during steady traffic; also check the warmup counters on new runs.
  Safety bounds: 250,000 riders (10,000 in `mixed` or `https-mixed`),
  10,000 devices (5,000 for `phones`, 50,000 for either `spread` profile), product
  ≤90 million. All edit profiles allow up to 20,000 readers and 1–2,000
  reporting devices. The mTLS and gRPC profiles allow 1–10,000
  reporting devices. These are test limits.
  The client aborts requests after four seconds. More than 100 ms of
  scheduling delay or a full pending queue counts as a miss.

For a larger fleet, keep 1,000 riders and vary the second argument, then
repeat selected points with `spread`. To increase both independently use
the same commands with the HTTPS profile:

```sh
bun run capacity 1000 600
bun run capacity 1000 1000
bun run capacity 1000 2000
bun run capacity 1000 2000 spread
bun run capacity 2500 600 https
bun run capacity 5000 1000 https
bun run capacity 10000 2000 https
```

Read the JSON and check the guard conditions before each increase.
Do not overlap runs. `SIM_FLEET` and the managed worker retain their own
2,000-unit caps. Larger trials provision a real live-mode device per
vehicle in the disposable database through the operator API. They do not
increase the size of the demo or practice service.

## Where each millisecond went

**Tight loop.** In a separate compiled Bun process, seed 300 road drivers,
advance 150 and freeze the clock. Issue sequential loopback GETs with the
same base and gzip, discard 400, then measure 2,000. Compare the real route
with a single Hono route and a Bun handler returning the same 3,994 bytes
and headers. Repeat in reverse order. Medians in microseconds:

| Handler | HTTP round trip | Handler alone |
| --- | ---: | ---: |
| Bun, fixed response | 21.6–24.4 | 0.44–0.60 |
| Hono, fixed response | 24.5–26.7 | 0.54–0.63 |
| Aayo, shared response | 27.8–29.0 | 1.45–1.54 |

Handler samples timed 20 batches of 2,000 calls reusing a request, after
five warmups. A response clone took 0.17 µs there and 24.4 µs over HTTP.
These are hot, cached, in-process measurements with the earlier format.
Keep Hono and the common security headers. Removing middleware cannot
recover a millisecond here. The idle gaps between real polls introduce
sleep, scheduling and clock variation absent from this loop.

**Low load.** At ten readers an empty feed had p50/p95 of 0.68/1.19 ms.
With 300 devices the first two gzip trials gave 1.31/4.18 and 1.00/1.70 ms.
In the second, first-seen p50 was 1.35 ms and shared p50 was 0.38 ms.
Only 40 reads enter each ten-reader p95; the third slowest sets it.
At 100 riders, p95 was 1.14 and 1.44 ms. More readers reused the same
one-second frame. Distributing the 300 devices individually brought
ten-reader upload p95 from 2.01 to 1.04 ms, while write calls grew from
1.44 to 1.60 MB. Prefer naturally staggered devices over synchronized
bursts. Keep batching for reports already waiting together.

### After tuning, 300 reporting devices

The following are milliseconds, **p50 / p95 / p99**. The first repeat
restarts everything, including the file. The proxy receives a browser's
encoding list; the direct HTTP rows request gzip. All these runs advanced
all 300 devices, with zero misses or errors.

| Riders | Transport | GET | POST | Body Mbit/s | Bun / proxy / client CPU % |
| ---: | --- | ---: | ---: | ---: | ---: |
| 10 | HTTP | 0.92 / 1.70 / 1.94 | 1.16 / 2.10 / 2.23 | 0.05 | 0.75 / — / 0.60 |
| 10 | HTTP repeat | 0.95 / 1.60 / 2.04 | 1.19 / 1.99 / 2.20 | 0.05 | 0.70 / — / 0.60 |
| 100 | HTTP | 0.49 / 1.11 / 1.44 | 1.12 / 1.74 / 2.01 | 0.49 | 1.05 / — / 1.05 |
| 100 | HTTP, browser encodings | 0.54 / 1.19 / 1.70 | 1.10 / 1.88 / 2.12 | 0.48 | 1.00 / — / 1.00 |
| 1,000 | HTTP | 0.33 / 0.69 / 0.90 | 1.06 / 1.44 / 1.62 | 4.96 | 2.95 / — / 4.20 |
| 1,000 | HTTP repeat | 0.31 / 0.65 / 0.88 | 1.08 / 1.88 / 2.20 | 4.96 | 3.05 / — / 4.20 |
| 10 | HTTPS | 1.44 / 2.26 / 2.42 | 1.61 / 2.65 / 2.91 | 0.05 | 0.65 / 0.80 / 0.65 |
| 100 | HTTPS | 0.97 / 1.70 / 2.17 | 1.55 / 2.01 / 2.56 | 0.48 | 1.00 / 1.55 / 1.15 |
| 1,000 | HTTPS | 0.64 / 1.04 / 1.31 | 1.34 / 1.82 / 2.01 | 4.82 | 3.10 / 7.90 / 4.65 |
| 2,500 | HTTPS | 0.40 / 0.99 / 1.26 | 1.23 / 1.81 / 2.28 | 12.03 | 4.40 / 14.05 / 6.75 |
| 5,000 | HTTPS | 0.70 / 1.20 / 1.62 | 1.41 / 3.30 / 6.27 | 23.89 | 7.85 / 30.45 / 13.05 |
| 10,000 | HTTPS | 0.60 / 1.15 / 1.51 | 1.28 / 2.81 / 3.29 | 48.07 | 9.95 / 46.35 / 15.85 |

At 1,000 readers the direct test used 3,099 bytes per refresh. The
previous 4,297-byte result used the older encoding and a different CPU
quota. For a direct comparison, use the deterministic frames below.
Realistic devices have independent reporting jitter and can miss reports.
Check delivery age at the screen as well as HTTP latency: a 10-second
reporting interval, up to a second of snapshot sharing and a five-second
poll can dominate several milliseconds of request time.

### First proxy ramp and the startup limit

Hold devices at 300. These trials used the column format before the
per-section traffic change. All successful rows finished four measured
reads per rider and 600 authenticated uploads. CPU is percent of one core.

| Riders | GET p95 / p99 ms | POST p95 / p99 ms | Mbit/s | Bun | Caddy | Client | Peak pending |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 repeat | 1.19 / 1.63 | 3.49 / 4.81 | 47.63 | 10.30 | 48.50 | 16.30 | 18 |
| 20,000 | 1.03 / 1.42 | 2.71 / 5.05 | 96.25 | 12.30 | 66.99 | 19.90 | 25 |
| 30,000 | 0.92 / 1.24 | 1.60 / 1.74 | 141.86 | 13.25 | 75.69 | 20.60 | 50 |
| 40,000 | 0.92 / 1.22 | 2.33 / 3.82 | 189.62 | 14.85 | 87.69 | 22.70 | 47 |
| 40,000 repeat | 0.98 / 1.39 | 2.10 / 2.44 | 189.63 | 14.95 | 85.44 | 23.35 | 108 |
| 50,000 | 0.94 / 1.37 | 1.58 / 2.02 | 238.92 | 16.15 | 95.99 | 24.95 | 108 |
| 60,000 | 0.91 / 1.28 | 1.74 / 2.57 | 286.43 | 17.65 | 107.79 | 26.80 | 226 |

The 60,000-reader warmup included a 37 ms full read; steady maximum was
13.44 ms. At 70,000, the initial wave reached the driver's 256-pending
limit. It dropped 21 slots with zero HTTP failures and zero slots over
100 ms late. **That run failed.** To separate connection creation from
application work, cap the generator's HTTP concurrency at 96 and allow
512 outstanding jobs, counting client queueing in request latency. Report
the warmup and steady queue peaks independently. The production listener
and its body limits did not change.

At 40,000 readers, skipping only `GET /api/live` access logs (`log_skip`
with a method and path matcher) took Caddy to 79.0% CPU and GET p95 to
0.99 ms. Sampling the log (first 50 per second, then every 100th) used
81.45% at 1.01 ms. Neither improved latency over the two controls.
Keep the filtered logs, budget for storage and watch production log volume.

### Repeat with bounded client concurrency

After the section change and the client queue adjustment, repeat from
10 riders. With 300 reporters, direct gzip GET p50 / p95 measured
1.15 / 4.23 ms at 10, 0.62 / 1.61 at 100 and 0.30 / 0.71 at 1,000.
At ten, 22 of 40 reads were first observations of a response. Their p95
was 4.62 ms; the other 18 took 1.54 ms at p95. At 1,000, GETs averaged
3,098 bytes. Short runs see little traffic history at the start, so use
the [mature replay](#lossless-feed-experiments) for bandwidth comparisons.

The HTTPS series used one full initial GET per rider, then four updates
each. There were no failed, dropped or late requests, no throttled CPU
periods and no mismatches with SQLite. The peak column is outstanding
client jobs in warmup / measurement. Bandwidth is for response bodies
during measurement.

| Riders | GET p95 / p99 ms | POST p95 ms | Mbit/s | CPU % Bun / Caddy / client | Peak |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 1.54 / 1.88 | 3.23 | 4.77 | 2.6 / 8.5 / 3.6 | 7 / 7 |
| 10,000 | 1.14 / 1.47 | 2.85 | 48.75 | 9.9 / 43.7 / 15.5 | 12 / 13 |
| 40,000 | 0.96 / 1.34 | 1.88 | 192.95 | 14.8 / 85.7 / 23.3 | 30 / 48 |
| 60,000 | 0.91 / 1.31 | 2.05 | 285.49 | 17.6 / 108.4 / 27.2 | 41 / 118 |
| 70,000 | 0.90 / 1.34 | 2.01 | 334.16 | 19.0 / 118.6 / 29.2 | 329 / 116 |
| 80,000 | 0.91 / 1.38 | 1.98 | 386.63 | 20.4 / 131.2 / 31.9 | 192 / 198 |
| 90,000 | 0.92 / 1.36 | 2.06 | 433.88 | 21.5 / 138.7 / 33.2 | 318 / 197 |
| 100,000 | 0.95 / 1.56 | 1.77 | 483.86 | 23.1 / 152.2 / 36.6 | 416 / 235 |
| 110,000 | 1.00 / 1.64 | 1.96 | 526.72 | 24.1 / 162.5 / 38.5 | 444 / 180 |
| 120,000 | 1.06 / 1.82 | 1.89 | 582.79 | 25.2 / 173.6 / 40.8 | 370 / 232 |

The last row completed **480,000 incremental reads and 600 uploads** in
20.002 seconds. All 300 positions advanced and the oldest observed fix
was 10.804 s. Full-read maximum was 35.44 ms. The service used 75.8 MiB
RSS at the end and the whole group peaked at 156.8 MiB. This low memory
use depends on connection reuse. The [link budget](#from-a-refresh-to-a-link-budget)
also has to cover the startup wave: 120,000 full 10 kB responses in five
seconds would need 1.92 Gbit/s just for bodies.

The next step at 130,000 hit 512 pending jobs on the initial wave.
The driver dropped 21 slots, with no HTTP failures or dispatch delays over
100 ms. This stopped the ramp. Separate the ongoing rate from startup
before changing the server or its resource limits.

### Isolating the proxy

With the compact full format, compare direct HTTP (`browser`), a
temporary Bun TLS listener and Caddy (`https`). Run all three at each
size before increasing riders. Keep the browser encoding list, Hono
routes, SQLite, sender timing, client concurrency and four-core budget
fixed. For the middle case, use an isolated copy of the compiled service
with a second `Bun.serve` on `127.0.0.1:0`. Give it the same kind of
one-day EC certificate as the proxy fixture, a 15 s idle timeout, an
8,192-byte body limit and only `/api/live` and `/api/telemetry`. Verify
the certificate in the driver. Provision through the ordinary loopback
listener in all cases. The temporary listener has no proxy access logs
or certificate renewal. It is a measurement fixture only.

All **1,572,000 incremental reads and 7,200 uploads** passed. These are
20-second runs with 300 GPS. The CPU columns exclude the generator and
show percent of one core. The last one includes both Bun and Caddy.

| Riders | GET p95 ms: HTTP / Bun TLS / proxy | POST p95 ms: HTTP / Bun TLS / proxy | HTTP CPU | Bun TLS CPU | Proxied CPU |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 0.88 / 0.96 / 1.66 | 3.17 / 2.98 / 4.13 | 3.45 | 3.70 | 16.50 |
| 10,000 | 0.53 / 0.60 / 1.14 | 3.42 / 2.26 / 2.40 | 9.35 | 10.65 | 56.90 |
| 40,000 | 0.44 / 0.49 / 0.99 | 1.21 / 1.88 / 1.82 | 14.55 | 15.00 | 99.69 |
| 80,000 | 0.57 / 0.40 / 0.94 | 1.46 / 1.66 / 2.38 | 19.15 | 21.75 | 151.33 |

At 80,000, the two TLS trials sent 381.66 and 381.98 Mbit/s of measured
bodies. Caddy alone used 130.98% CPU. The proxy path accounted for most
of the CPU difference; removing encryption alone saved little with warm
connections. The small latency differences can also reflect scheduling.
This comparison includes forwarding, logging and a second HTTP hop, and
does not isolate their individual costs. First loads at this rate already
required ~986 Mbit/s in five seconds through the proxy, before framing.

This first comparison kept Caddy for managed certificates, request limits
and filtered access logs. The [next comparison](benchmarks/iterations.md#rider-https)
added nginx for the rider site and retained Caddy for managed GPS.
If a managed edge already supplies these functions, benchmark a protected
origin with the same safeguards and real connection reuse. The direct
fixture does not test a public TLS deployment.

### Retesting the initial wave

Keep the 96-request HTTP concurrency limit, 512-job queue and five-second
window. The compact web format with browser encodings passed 100,000 and
120,000 riders through Caddy. At 130,000, **the startup still failed**:
21 missed slots, no dispatch delay over 100 ms, no HTTP error and 512
pending. The whole failed unit ran for only 0.94 s including setup. At
26,000 GET/s, a 19.7 ms pause can fill that queue. A smaller body on
its own did not eliminate the startup limit.

| Riders | Full GET p95 / max ms | Full bytes | Warmup / timed jobs at peak | Group CPU % warmup / timed | Timed GET / POST p95 ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100,000 | 1.05 / 25.77 | 7,725 | 247 / 177 | 245 / 213 | 0.97 / 1.71 |
| 120,000 | 1.25 / 23.71 | 7,728 | 399 / 252 | 279 / 249 | 1.12 / 2.36 |

Neither passing run recorded a throttled period in either phase. At
120,000 the full responses used 1.48 Gbit/s of bodies during warmup,
versus 578 Mbit/s for 480,000 subsequent updates. Both figures exclude
network overhead. The localhost link can carry the startup rate; neither
of the target connections can.

To isolate demand after startup, give adjacent readers initial cursors
from 1,000 warmup GETs (`https-resident`). Then measure all riders at
exactly the usual rate. A second experiment keeps one initial full GET
per rider and prepares the HTTP pool with parallel health requests
(`https-preconnect`). It never requests a live frame in advance. The
same stop rules apply to both.

| Setup | Riders | Timed GET p95 / p99 ms | POST p95 ms | Timed peak jobs | Timed group CPU % | Outcome |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Resident | 80,000 | 0.93 / 1.54 | 2.13 | 151 | 183 | Passed |
| Resident | 120,000 | 1.30 / 2.91 | 2.79 | 487 | 251 | Passed |
| Resident | 130,000 | 1.50 / 3.84 | 2.49 | 489 | 266 | Passed |
| Resident | 140,000 | 3.34 / 6.25 | 5.17 | 512 | 303 | Failed |
| Preconnect | 120,000 | 1.07 / 1.76 | 1.84 | 242 | 243 | Passed |
| Preconnect | 130,000 | 1.19 / 2.43 | 2.40 | 336 | 257 | Passed |
| Preconnect | 140,000 | 1.41 / 4.08 | 4.03 | 294 | 286 | Passed |

The failed resident run missed six reads, with two throttled periods.
Of 559,994 completed reads, six were full responses: missing a slot
can cost another full fleet when the previous cursor expires. All 600
uploads succeeded. Peak group memory was only 187 MiB. The 1,000 seed
reads average 200/s, so starting the measured phase at 28,000/s also
forces the driver to increase concurrency suddenly.

In order, the health requests took 26.01, 21.23 and 18.84 ms. Each is
comparable to the time needed to fill the pending queue. All 1,560,000
timed reads in these runs were incremental, without throttling. At
140,000 the initial five seconds carried **1.72 Gbit/s of bodies**.
This isolates a startup effect in the test client. Preconnecting a
generator does not prepare a new passenger's TLS session. A mature
HTTP/2 stream of polls at 130,000 / 140,000 riders would itself use
~737 / 794 Mbit/s before arrivals, above the 700 Mbit/s planning budget.
Use the lower, repeatable service rates when planning a deployment.

Repeat with the maintained `https-preconnect` profile. At 1,000,
120,000 and 130,000 riders all checks passed; the last took 21.22 ms
to prepare the pool, then used 305% group CPU during warmup and 256%
during measurement. At 140,000 the driver completed every request
(560,000 updates at 1.27 ms p95, 600 uploads at 2.41 ms p95) but the
outer ramp **stopped on two throttled periods during warmup**. Average
group CPU for the initial wave was 316%, falling to 275% with no further
throttling during measurement. This is why the driver reports both
windows. No larger population was attempted on this path.

### Separate HTTP/2 connections

Connection count has a different cost. Give each virtual rider a fresh
Go 1.27.4 `http.Transport` with one connection, HTTP/2 enabled, a 20 s
idle timeout, TLS 1.3 and just the local test CA. Request gzip, read the
whole body, and use `httptrace.GotConn` to verify a unique local port
and reuse on every update. Stagger the first GETs over five seconds, then
do three more at five-second intervals per rider and keep the sockets open
to the end. Check the HTTP version, length, cursor and base for each
request and decode each distinct entity. Use 300 simulated devices, with
six authenticated POSTs every 200 ms directly to Bun. The four-core quota
includes both ends, including all TLS handshakes. Set the per-process
descriptor limit to 32,768. Abort at 257 in flight or more than 100 ms
dispatch delay. Use a separate host and sufficient client ports for a
production test.

| Distinct connections | Reused reads | Cold p95 ms | Warm p95 / p99 ms | Peak pending | Combined peak |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 30 | 12.65 | 5.20 / 5.40 | 1 | 130 MiB |
| 100 | 300 | 9.19 | 3.29 / 5.42 | 1 | 129 MiB |
| 1,000 | 3,000 | 4.91 | 1.90 / 2.27 | 4 | 263 MiB |
| 2,500 | 7,500 | 4.42 | 1.68 / 2.14 | 13 | 560 MiB |
| 5,000 | 15,000 | 3.37 | 1.40 / 1.90 | 28 | 1.0 GiB |
| 10,000 | 30,000 | 2.36 | 1.17 / 1.63 | 65 | 1.9 GiB |
| 15,000 | 45,000 | 7.96 | 1.06 / 1.73 | 133 | 2.8 GiB |

The first 20,000 attempt stopped 4.59 s into startup at the pressure
check. It averaged 3.40 CPU equivalents including setup, with 2.2 GiB peak.
That assertion combined pending count and lateness. It gave no basis for
calling either one the cause. Subsequent runs record them separately.

At 20,000, spreading initial connections over **10 seconds** on four CPU
equivalents reached 257 pending with 26.9 ms of dispatch delay and six
throttled periods. Keep the pressure guard. Change arrival rate first.
For these socket trials only, stop at 5.5 GiB current group usage or
under 8 GiB available host memory. The 8 GiB hard ceiling remained.

| Opening window | CPU quota | Outcome | Cold p95 ms | Warm p95 / p99 / max ms | Peak jobs | Throttled periods | Peak MiB |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 10 s | 4 | Stopped | — | — | 257 | 6 | 2,847 |
| 15 s | 4 | 60,000 updates | 2.22 | 0.88 / 1.51 / 124.29 | 102 | 5 | 3,984 |
| 10 s | 5 | 60,000 updates | 3.32 | 0.90 / 1.87 / 21.75 | 75 | 3 | 4,058 |

The four-core, 15 s repeat reached 1,644 MiB proxy RSS and 2,064 MiB
client RSS, with Bun around 70 MiB. All 20,000 connections stayed open.
Throttling includes the generator and final close. The five-core check
was triggered by CPU throttling; it did not justify more memory. Use
separate generators before inferring a production CPU count. A browser
behind a CDN may keep its TLS connection at the edge; uncached live GETs
still reach the server.

The 15 s ramp overlaps the update phase, so the earliest clients finish
their last update as the final clients join. For a separate steady test,
keep polling throughout a **20 s ramp** and measure three further cycles
with everyone active. On four CPU equivalents 20,000 sockets completed
30,000 updates while opening and **60,000 after opening** at 0.66 ms
steady p95, 1.05 ms p99 and 181.97 ms maximum. Peak was 3,977 MiB. Five
throttled periods occurred by the end of the ramp; the counter was still
five ten seconds later and reached six by shutdown. The combined CPU
rate from seconds 20 to 30 was 135% compared with 269% from 15 to 20.
Rate-limit reconnections and check long pauses as well as p95.

Repeat with 2,000 GPS devices posting in groups of 40 directly to Bun.
Use a five-second ramp, the original full JSON first and three gzip
updates on each socket. All three sizes passed without throttling:

| Connections | Updates | Cold p95 ms | Warm p95 / p99 ms | Peak jobs | Peak MiB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 3,000 | 4.86 | 2.16 / 5.81 | 4 | 393 |
| 3,000 | 9,000 | 3.18 | 1.49 / 4.56 | 15 | 1,069 |
| 6,000 | 18,000 | 3.17 | 1.07 / 3.95 | 49 | 2,049 |

### An edit with riders connected

Use the same independent HTTP/2 client, now requesting gzip and
`Aayo-Full: columns-v1`. Keep all sockets open and polling through the
opening window and **three complete cycles afterwards**. Before the run,
sign in to the disposable server and read the revision of the first
tracked vehicle. About four seconds after the last connection opens,
change its name through the operator PUT with the same route and the
required `If-Match`. Send this edit and GPS uploads directly to Bun.
Continue all rider requests through Caddy.

Check that each initial body has the original name and that **each
connection receives exactly one replacement** with the new name, no
base and a complete set of IDs. Every incremental response must name
that reader's last cursor, including after the edit. Count compressed
replacement bytes and time each request through the final response byte.
Results on four CPU equivalents:

| Sockets | GPS | Opening window | PUT ms | Replacement GET p95 / max ms | Bytes per replacement | Peak MiB | Throttled periods |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 300 | 5 s | 1.50 | 1.95 / 3.53 | 8,239 | 256 | 0 |
| 1,000 | 2,000 | 5 s | 3.02 | 2.47 / 17.85 | 49,394 | 411 | 0 |
| 3,000 | 2,000 | 5 s | 2.73 | 1.93 / 14.16 | 49,084 | 1,078 | 0 |
| 6,000 | 2,000 | 5 s | 1.11 | 1.54 / 18.03 | 49,013 | 2,053 | 0 |
| 15,000 | 300 | 15 s | 1.66 | 0.91 / 5.26 | 8,197 | 2,929 | 1 |
| 20,000 | 300 | 25 s | 1.81 | 0.98 / 7.32 | 8,374 | 3,953 | 8 |

All 46,000 replacements arrived, alongside 92,000 incremental reads in
the three cycles and 55,000 additional updates during opening. At 20,000,
115 jobs were outstanding at peak. Four throttled periods accrued during
opening, two more by five seconds afterwards and two more by shutdown.
The 20,000 replacements used 167.49 MB in a polling interval, equivalent
to 268 Mbit/s of bodies for five seconds. With only 6,000 readers but
2,000 vehicles the same edit took **294.08 MB**, or **471 Mbit/s**.
These files have short traffic histories. Use mature responses and
allow for overhead in the [link budget](#from-a-refresh-to-a-link-budget).
A fast PUT does not imply a cheap edit for riders. Avoid making a long
series of separate, nonurgent edits during peak service. Withdrawals
must still invalidate the feed immediately.

With the same 20,000 sockets and 25 s opening window, raise the **shared
CPU quota only** to five equivalents after observing the eight throttled
periods. Memory stayed at 8 GiB maximum. This repeat also delivered
20,000 replacements and 80,000 incremental reads (40,000 during opening).
No throttling was recorded through second 35, and one period was recorded
by shutdown. Peak memory was 3,953 MiB. Replacement GET p95 went from
0.98 to 1.40 ms and maximum from 7.32 to 5.47 ms. Extra CPU reduced
throttling but did not improve the typical recovery request.

The final five-core runs kept the 25 s window and 300 devices. Each
reader received one replacement and the polls resumed from its new cursor.

| Sockets | Updates during opening | Subsequent reads | Replacement p95 / max ms | Peak jobs | Peak MiB | Throttled periods |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 22,500 | 45,000 | 67,500 | 0.95 / 22.56 | 139 | 4,362 | 3 |
| 25,000 | 50,000 | 75,000 | 2.08 / 11.55 | 152 | 4,851 | 2 |

At 25,000 the responses to the edit used 210 MB. At second 35 the
generator used 2,602 MiB RSS, Caddy 1,952 MiB and Bun 70 MiB. Stop
here: the client count reached the fixture limit, the group was within
800 MiB of its 5.5 GiB early stop and there was still brief throttling.
The connection count alone gives no reason to raise the VM target.

## Increasing GPS independently

Hold 1,000 visible riders at 200 GET/s. Each device sends one authenticated
report every ten seconds, initially in 50 groups. Use direct HTTP and
gzip to isolate the cost of a growing fleet. Each row completed 4,000
incremental reads and two uploads per device with all the expected
timestamps in SQLite. No requests failed or missed their slot.

| Devices | POST/s | GET p95 / p99 ms | POST p95 / p99 ms | Bytes/GET | Body Mbit/s | Server CPU % | `wchar`/fix |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | 30 | 0.71 / 0.96 | 3.20 / 3.40 | 3,098 | 4.96 | 2.05 | 2,445 |
| 600 | 60 | 1.01 / 3.01 | 4.72 / 4.94 | 5,923 | 9.48 | 5.20 | 2,348 |
| 1,000 | 100 | 0.88 / 2.61 | 6.50 / 8.37 | 9,554 | 15.29 | 3.85 | 2,408 |
| 2,000 | 200 | 1.37 / 4.45 | 9.47 / 19.62 | 18,473 | 29.56 | 6.65 | 2,110 |
| 3,000 | 300 | 1.30 / 5.45 | 11.59 / 21.48 | 27,606 | 44.17 | 6.00 | 2,035 |
| 5,000 | 500 | 2.31 / 8.86 | 12.69 / 23.67 | 44,646 | 71.43 | 8.35 | 1,900 |
| 7,500 | 750 | 6.15 / 12.53 | 14.39 / 26.74 | 65,758 | 105.21 | 11.10 | 1,872 |
| 10,000 | 1,000 | 9.74 / 17.04 | 21.53 / 33.11 | 86,721 | 138.75 | 13.60 | 1,832 |

First-seen median latency grew from 0.97 to 12.18 ms. Repeated reads
took 0.30 to 0.59 ms at those endpoints. More importantly, at 10,000
devices each group releases **200 simultaneous reports**. The generator
can have only 96 active HTTP requests, and a checkpoint, snapshot or
client decode can coincide with that burst. Compare the same number of
requests with `spread` before attributing a slow upload to SQLite.

| Devices | GET p95 / p99 ms | POST p95 / p99 ms | Peak pending | Server CPU % | `wchar`/fix |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2,000 | 0.90 / 2.57 | 1.25 / 3.99 | 6 | 10.10 | 2,370 |
| 5,000 | 0.64 / 6.04 | 0.76 / 6.58 | 12 | 12.55 | 2,199 |
| 10,000 | 0.72 / 13.92 | 0.78 / 15.70 | 69 | 16.85 | 2,065 |

Spreading 10,000 reporters brought p95 dispatch lag from 5.67 to 1.04 ms
and peak outstanding work from 204 to 69. First-seen median was still
11.99 ms. The slowest upload took 64.53 ms; p95 alone hides those stalls.
Server `wchar` rose from 36.63 to 41.30 MB, while kernel `write_bytes`
rose from 41.94 to 42.20 MB. Independently phased GPS units are desirable.
Keep the small same-turn transaction group for coincident reports. Do
not add a fleet-wide wait or require a shared device key.

The last spread run measured about 158 bytes of JSON per upload, roughly
1.26 Mbit/s inbound before headers. Its **outbound** response bodies used
137.52 Mbit/s. At 250 kB/s a single 85,954-byte update takes ~344 ms to
download before decoding and painting. This point establishes 1,000
updates/s for a short period. It does not establish a maximum for SQLite
or usability of a 10,000-vehicle phone map. For such a fleet, measure
route or region subscriptions separately.
Keep the full network available for planning, transfers and nearby stops.

### How far staggered devices went

The 10,000 limit protects the 200 ms burst mode. With 69 outstanding
jobs at peak, ~202 MiB for the group and no throttling at 10,000 spread
devices, raise only the `spread` input bound. Keep four CPU equivalents,
8 GiB, 1,000 readers, 512 pending jobs and the same stop rules. Run
`bun run capacity 1000 15000 spread` and change the device count in
the order below. This stress test has far more vehicles per line than a
real pilot would have.

| GPS | POST/s | GET p95 / p99 ms | POST p95 / p99 ms | Body Mbit/s | Peak pending, warm / timed | Peak MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 15,000 | 1,500 | 0.79 / 22.61 | 0.89 / 22.55 | 201.87 | 63 / 55 | 266 |
| 20,000 | 2,000 | 4.44 / 30.78 | 6.76 / 33.27 | 265.53 | 107 / 97 | 371 |
| 25,000 | 2,500 | 7.81 / 37.94 | 12.39 / 41.86 | 329.62 | 156 / 147 | 437 |
| 30,000 | 3,000 | 12.14 / 45.27 | 15.81 / 46.78 | 393.47 | 233 / 190 | 540 |
| 40,000 | 4,000 | 33.02 / 66.85 | 32.31 / 68.55 | 521.09 | 403 / 337 | 649 |
| 50,000 | 5,000 offered | Stopped during warmup | — | — | 512 / — | 430 |

At 40,000 all **80,000 uploads** and 4,000 reads passed and the audit
matched every device. The oldest sampled fix was 11.033 s. Server CPU
was 34.1% of one core, the client used 23.25%, `wchar` was 103.04 MB and
`write_bytes` 106.52 MB. That is ~5.3 MB/s of kernel-accounted writes.
Full-read maximum reached 128.83 ms; first-seen incremental p95 reached
62.22 ms while repeated reads had a median of 0.39 ms. In a single event
loop, other requests wait for a big snapshot even at low average CPU.
At 50,000 the driver dropped 21 warmup slots, none over 100 ms late and
no HTTP errors. This failed the admission test. More RAM would not
shorten those pauses.

### Cost of the first snapshot

With a full frame available before concurrent work, 40,000 and 50,000
devices passed. At 50,000 the driver completed 100,000 uploads and
4,000 incremental GETs in 20.001 s. Their p95s were 44.18 and 46.41 ms.
It reached 494 of 512 pending jobs. The server used 38.5% CPU and the
whole group peaked at 827 MiB. These probes motivated `spread-resident`.
They give little headroom for variation, let alone a restart. An average
405 kB update also needs 1.62 s at 250 kB/s on each phone.

To separate SQLite, object conversion and compression, seed the road
drivers, advance four batches ten seconds apart and freeze the clock.
Use a separate file per size. Run the [same ordered query](../backend/src/fleet.ts)
with `all()` and `values()`, then with each proposed mapping, alternating
order. Require the same field values as a complete snapshot. Measure
traffic separately and time JSON encoding and compression on the same
snapshot. Discard two rounds, take the median of 58 query runs at 300
and 2,000 or 14 at larger sizes, and eight encodes. Times in ms, on a
compiled build:

| GPS | SQL objects / arrays | SQL + old mapping / explicit fields / tuples | Traffic | JSON to UTF-8 | gzip / Brotli |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | 0.13 / 0.14 | 0.17 / 0.15 / 0.16 | 0.09 | 0.09 | 0.22 / 0.17 |
| 2,000 | 1.08 / 1.17 | 1.34 / 1.24 / 1.30 | 0.32 | 0.60 | 0.80 / 1.50 |
| 10,000 | 5.67 / 6.13 | 7.04 / 6.65 / 7.15 | 0.42 | 4.48 | 3.94 / 7.52 |
| 40,000 | 26.48 / 28.50 | 32.42 / 29.32 / 30.95 | 0.41 | 20.72 | 16.19 / 30.61 |

Keep named SQLite rows and explicitly construct the public fields. That
avoids two copies via object rest and spread, and adding a column to the
query no longer exposes it by default. Positional tuples coupled the
mapping to SQL column order without improving these timings. The large
case still has to serialize 14.2 MB and compress it on the event loop.
The incremental path skips that full-body work until someone needs it.

Rebuild and start again with 300 devices. GET p95 at 10, 100 and 1,000
riders was 4.80, 2.87 and 0.87 ms. The first two are higher than in the
previous series. At ten, even the median repeated read was 1.92 ms and
dispatch lag p95 reached 3.06 ms. There are only 40 reads and no evidence
of a general latency improvement at this size. With 1,000 riders and
2,000 / 10,000 / 40,000 staggered devices the GET p95s were 0.84 / 0.58 /
31.26 ms and POST p95s 1.16 / 0.59 / 30.96 ms. At 40,000 the timed queue
peak fell from 337 to 309, but the maximum warmup read grew to 137 ms.
50,000 again missed 21 slots at the 512-job limit. Keep the simpler
mapping and budget for cold starts separately.

On the same build, `spread-resident` timed the isolated first fleet at
68.03 ms for 40,000 and 92.89 ms for 50,000 devices. At 50,000 it then
completed all 100,000 reports, with 45.72 ms upload p95, 80.82 ms p99,
488 pending at peak and 805.7 MiB group peak. A single scheduled GET
every five seconds per rider still produced 648.77 Mbit/s of bodies.

### Choosing a reporting interval

Repeat the short direct gzip trials with 1,000 readers and 300 devices.
Each row includes 4,000 reads. The comparison changes the sender timing
or disables incremental reads; none changed authentication or GPS checks.

| Mode | Uploads | Oldest fix s | GET / POST p95 ms | Bytes/read | Body Mbit/s | Server `wchar` MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 s in groups | 600 | 10.82 | 0.87 / 3.14 | 3,128 | 5.00 | 1.45 |
| 10 s individually | 600 | 11.00 | 0.89 / 1.60 | 3,106 | 4.97 | 1.62 |
| 5 s in groups | 1,200 | 5.84 | 0.91 / 4.65 | 5,476 | 8.76 | 2.24 |
| 10 s, original full GETs | 600 | 10.82 | 0.91 / 3.37 | 10,818 | 17.31 | 1.40 |

At ten readers individual phasing also lowered upload p95 from 3.90 to
1.87 ms and dispatch p95 from 3.06 to 1.36 ms. Keep ten seconds as a
starting point. Five-second reporting may help a busy boarding point,
but it raised rider bytes by ~75%. Check with a driver and an observer
before drawing conclusions about [boarding accuracy](verification.md#when-a-bus-runs-slowly-or-passes-a-stop).

### Receiver faults

`bun run capacity:replay --receivers` feeds the [practice receiver](../backend/src/road-service.ts)
through the authenticated Hono route for ten simulated minutes. The
in-process test uses the same quality checks and write grouping, a clock
step of five seconds, capture offsets within each step and in-memory
SQLite. It includes radio gaps, late reports, duplicate delivery, drift,
poor accuracy and jumps. Confirm each vehicle's public timestamp against
the last accepted report and compare every reconstructed frame to a full
snapshot. The `stale` column counts vehicle observations past the 45 s
prediction window across all 121 frames. A single gap can span several
observations. These are deterministic test cases, not rates from a field
survey.

| GPS | Skipped | Accepted | Duplicate | Accuracy 422 | Jump 422 | Stale | Mature Brotli bytes |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | 395 | 17,746 | 70 | 72 | 17 | 143 | 3,202 |
| 2,000 | 2,598 | 118,353 | 454 | 485 | 110 | 942 | 17,045 |

No rejected fix refreshed the public position. The radio model changed
the mean mature update size by less than 1%. Real hardware can have
different numeric precision, clock drift, offline gaps and retry behavior.
Use operator-approved captures to revise the budget.

### Mutual TLS and connection reuse

**Keep the connection open between ten-second reports when the radio
permits.** At 2,000 devices, Caddy used about 10% of one CPU core with
reuse and 20% with new connections. Each request still carried its own
device token. Aayo checked the current assignment and wrote the reading
on every accepted POST.

Use the [two-site deployment](deployment.md#mutual-tls-for-gps-hardware)
and start with `bun run smoke:mtls`. The compiled worker first verified
delivery through Caddy to the live server. For the timing comparison use
the same [temporary sites and certificates](../tools/mtls-smoke.py) with a
Python 3.14.4 client instead of the worker. The server, Caddy and client
shared the usual four CPU equivalents, 8 GiB and zero swap. Caddy used
`GOMAXPROCS=2`. Allow 8,192 file descriptors per process.

1. Start a fresh database per row. Register one vehicle and one device
   per connection through the operator API. Cycle through the 42 routes.
   Use one staging gateway certificate and one distinct token per device.
2. Create one `http.client.HTTPSConnection` per device. Use verified
   TLS 1.3, HTTP/1.1, a four-second timeout and 12 client threads. Report
   a stationary point halfway through each route's shape array, accuracy
   10 m, with a fresh millisecond timestamp. Stagger the `N` uploads at
   `10 / N` second intervals. Exclude scheduling lag, include generating
   JSON, opening the connection if needed, and reading the full response.
3. Repeat on the **same sockets** in the next ten-second window. Close
   them all, then repeat with fresh handshakes. Check socket identity
   during reuse, no TLS session resumption on new connections, HTTP 202
   `accepted`, the stored timestamps and SQLite `quick_check` after each
   window. Check the public fleet count after the last window.

| GPS connections | POST/s | First p95 ms | Reused p95 ms | Reopened p95 ms | Group peak MiB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 1 | 7.662 | 3.039 | 9.713 | 132 |
| 100 | 10 | 7.931 | 3.474 | 8.671 | 129 |
| 300 | 30 | 7.336 | 3.047 | 8.018 | 148 |
| 1,000 | 100 | 3.659 | 2.500 | 5.396 | 173 |
| 2,000 | 200 | 3.987 | 2.215 | 3.712 | 291 |

All **10,230 authenticated uploads** matched SQLite. There were 6,820
new TLS connections and 3,410 reused sockets across the five rows.
No CPU throttling was recorded. Dispatch p95 stayed under 0.5 ms.
The slowest complete request took 22.23 ms. At 2,000 devices, the
Bun / Caddy / client CPU percentages were 5.2 / 20.3 / 22.5 on first
contact, 6.8 / 9.8 / 9.0 on reuse and 5.2 / 19.6 / 21.1 after reopening.

This isolates the GPS side on loopback. It has no concurrent rider
load, movement, radio delays or retries. The smaller rows have few
observations and more idle time. Compare columns **within a row**.
The difference includes TCP setup and TLS negotiation. To isolate the
extra cost of the client certificate, repeat with identical sockets and
server-only TLS. Before rollout test the actual modem's keepalive policy,
individual device certificates, expiry, handover and mass reconnects
alongside peak rider demand.

### GPS over gRPC or JSON?

**Use a long-lived `Track` stream when a native tracker can keep its
connection open.** For a modem that frequently reconnects, see
[the interrupted connection tests](#bun-and-go-gps-senders).
With the default Go flow control, a new gRPC call
for every reading used slightly more data than JSON.
On 2,000 open connections the default streaming client exchanged about
**233 bytes per fix including its receipt**, down from 345 for JSON.
It also took more memory. Both paths used a verified client certificate
and an independent token per device. The original HTTPS endpoint stays
available on the same GPS site. A [second trial](#flow-control-on-a-dedicated-tracker)
reduced the stream to **142 bytes** by changing the client.

To compare the three choices, start the [mTLS fixture](../tools/mtls-smoke.py)
with `staging(True)` in a private temporary directory. Use the compiled
server, Caddy 2.11.9, a Python supervisor and a Go 1.27.4 client in
**one** four-CPU, 8 GiB group. Set `GOMAXPROCS=2` for Caddy and the client.
Keep the 6 GiB high watermark and zero swap. Allow 16,384 descriptors
per process. Use a new database, new processes and new short-lived keys
for each protocol and size. No riders poll during these trials.

1. Register `bus0` with `unit0`, `bus1` with `unit1`, and so on through
   the admin API. Use the same stationary route points as the previous
   test, a measured speed of zero, course 175.5° and accuracy 8.25 m.
   Give each device its own TLS 1.3 connection, trusting only the temporary
   server certificate. Present one fleet gateway certificate on all of them.
2. Compare one Go `http.Transport` per device (`ForceAttemptHTTP2`,
   no compression), one `grpc-go` v1.85.0 `ClientConn` per device
   invoking `Report`, then one `Track` stream per device. Generate
   messages from [telemetry.proto](../backend/src/telemetry.proto) with
   `protoc-gen-go` v1.36.12. Disable retries. Send the bearer header on
   every POST or RPC. For `Track`, the RPC lasts across all three fixes.
3. Wrap the client's TCP connection **under TLS** and count actual
   `Read` and `Write` bytes in both directions. Include headers, TLS,
   acknowledgements and HTTP/2 control frames. Exclude TCP/IP framing
   and closing the connection. Spread the devices evenly over ten
   seconds, then repeat twice on those same sockets. Verify the
   connection count, every `accepted` or `ACCEPTED` result, the echoed
   millisecond timestamp for gRPC, all five stored numeric fields and
   `PRAGMA quick_check` after each window. Half-close every stream and
   require successful termination. Check the final public fleet size.

Latency runs from generating the reading through decoding the reply.
The first column of times includes connection setup. The next two are
the p95 of each ten-second reuse window. Bytes are per reading averaged
over the two reuse windows. Peak memory includes **both ends**.

| Devices | Method | First p95 ms | Reuse p95 ms | Up / down bytes | Peak MiB |
| ---: | --- | ---: | ---: | ---: | ---: |
| 10 | JSON | 9.722 | 3.278 / 3.651 | 226.2 / 116 | 144 |
| 10 | Report | 11.450 | 3.406 / 4.493 | 173.5 / 178 | 132 |
| 10 | Track | 11.504 | 2.617 / 2.321 | 147.0 / 84 | 131 |
| 100 | JSON | 8.940 | 3.201 / 3.003 | 227.2 / 116 | 127 |
| 100 | Report | 10.327 | 3.804 / 3.860 | 174.5 / 178 | 129 |
| 100 | Track | 10.293 | 2.216 / 2.272 | 147.9 / 84 | 130 |
| 1,000 | JSON | 4.927 | 2.500 / 2.271 | 228.2 / 116 | 206 |
| 1,000 | Report | 5.440 | 3.046 / 2.937 | 175.4 / 178 | 247 |
| 1,000 | Track | 6.100 | 1.907 / 1.857 | 148.9 / 84 | 314 |
| 2,000 | JSON | 3.975 | 1.950 / 2.069 | 228.7 / 116 | 338 |
| 2,000 | Report | 4.202 | 1.792 / 1.978 | 175.9 / 178 | 432 |
| 2,000 | Track | 5.215 | 1.524 / 1.462 | 149.4 / 84 | 556 |

All **27,990 reports** across 36 windows matched SQLite, with no CPU
throttling. At 2,000 devices, average warm Bun / Caddy / client CPU
percentages were 7.85 / 13.65 / 8.55 for JSON, 8.70 / 13.75 / 7.30 for
`Report` and 8.20 / 8.20 / 6.80 for `Track`. One hundred percent is one
CPU equivalent. The streaming gain came mainly from the proxy.

Average first-exchange totals were 5,022 / 4,850 / 4,795 bytes at that
size. Reconnecting on every fix would erase most of the benefit.
With reuse, streaming saved **32%** in both directions combined. At 200
reports per second this saves about **0.18 Mbit/s** in total, including
only **0.05 Mbit/s outbound**. That matters more to a tracker data plan
than to the host's rider capacity. A continuously reporting unit would
save about 29 MB over 30 days before packet overhead, radio retries or
reconnects. The measurements do not establish battery life, WAN latency
or an increase in the number of riders a given link can serve.

### Flow control on a dedicated tracker

The Go client normally estimates the bandwidth-delay product to size
its receive windows. On a channel that only receives a nine-byte
Protobuf receipt every ten seconds, the extra control traffic matters.
Repeat with `grpc.WithStaticStreamWindowSize(65535)`. In grpc-go
v1.85.0 this also selects a fixed connection window. Try 4 KiB read
and write buffers as a separate change. Keep client authentication,
server verification, precision and receipt checks identical.

Both new stream settings passed at ten devices. Repeat the JSON and
default streaming controls and both variants at 2,000 devices. All
**24,060 reports** in the six trials matched SQLite. The latency
columns show p95 for the two reuse windows. RSS is a final sample per
process; peak is the whole cgroup, including the supervisor and cache.

| 2,000 devices | Up / down bytes | Reuse p95 ms | Bun / Caddy / client RSS MiB | Peak MiB |
| --- | ---: | ---: | ---: | ---: |
| JSON | 228.7 / 116 | 1.972 / 1.954 | 72.6 / 185.2 / 138.0 | 346 |
| Track, default | 149.4 / 84 | 1.279 / 1.334 | 85.9 / 317.4 / 205.7 | 564 |
| Track, fixed | 97.4 / 45 | 1.520 / 1.447 | 87.5 / 298.5 / 204.5 | 541 |
| Track, fixed + 4 KiB buffers | 97.4 / 45 | 1.393 / 1.516 | 87.3 / 303.4 / 173.1 | 514 |

The fixed window saved another **91 bytes** per exchange. The difference
fits one HTTP/2 window update and ping upstream and its acknowledgement
downstream, including TLS record overhead. The byte counter cannot
identify individual encrypted frames. The 45-byte reply fits a nine-byte
receipt, five-byte gRPC envelope, nine-byte HTTP/2 frame header and 22
bytes of TLS overhead. Smaller buffers saved about 31 MiB of client RSS
in this test, with no further reduction in traffic. Neither change
improved latency consistently.

At 2,000 devices the average warm CPU split for Bun / Caddy / the Go
generator was **7.70 / 13.50 / 8.70%** for JSON and **7.90 / 5.85 /
5.75%** for the fixed window with smaller buffers. That puts the two
server processes together at about 0.21 and 0.14 cores respectively
for this GPS-only workload. With riders present, first measure how
much work goes into serving the map.

**Does this also help a single call?** Repeat `Report` with the same
fixed window and default buffers at 10 and 2,000 devices. All 6,030
additional readings matched. At 2,000, one RPC per reading now used
123.9 bytes up and 139 down, about **263 bytes** in total compared
with 354 by default. This beats the combined JSON total but uses a
larger reply. Warm p95 was 1.925 / 2.268 ms and the group peaked at
435 MiB. Use `Report` when the device can keep its channel open but
cannot manage a bidirectional stream.

For a dedicated Go tracker, trial the fixed window first. The [device
guide](devices.md#grpc-for-a-native-tracker) gives the settings. At one
report per ten seconds over 30 uninterrupted days, the sample would use
**37 MB** with fixed windows, **61 MB** with defaults or **89 MB** with
JSON. These estimates omit TCP/IP, later window updates, reconnects
and radio overhead. They cover this stationary capture format and Go
version. The [Bun gateway](../backend/src/gps-client.ts) uses grpc-js.
Check other SDKs independently. The host saves only about 0.11 Mbit/s
outbound at 2,000 devices with fixed windows, so keep the conservative
JSON allowance in the [rider budget](#from-a-refresh-to-a-link-budget).

### Bun and Go GPS senders

The earlier **59%** saving compares HTTP/2 JSON and a tuned gRPC stream
in the **same Go client**. To isolate the sender, the next test used
the [same Bun AOT server](../backend/src/server.ts), Caddy, SQLite and
stationary readings for every client. Only the sender implementations
changed. The [architecture decision](architecture.md#where-go-fits)
also considers the map, operator tools and practice worker.

**Reused stream:** Bun and tuned Go both exchanged **144 bytes per fix
and receipt** (99 up, 45 down). The slightly longer device IDs in this
test account for the difference from 142 bytes above. On this link
every client took about 86 ms at p95.

**Fresh connection for every fix:** streaming still used slightly fewer
bytes than JSON, but took about 250 ms at p95. JSON took about 168 ms.
That gap is about one extra round trip in this test. For a modem
that often disconnects, try JSON first if time to the next confirmed
position matters most.

The relay added **40 ms each way**. Start with ten devices per client
configuration, then 100 per configuration. The table shows the larger
run, **500 independent connections** in all. Each traffic column is
the mean of two rounds, including the reply. Each p95 column shows
the slower of the two rounds. RSS is for one sender process with 100
devices at the end of the second reused round.

| Sender | Reused bytes | Reused p95 ms | Reopened bytes | Reopened p95 ms | Sender RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Go, HTTP/2 JSON | 346 | 86.5 | 5,022 | 167.6 | 21.6 |
| Go, default `Track` | 235 | 85.6 | 4,776 | 249.5 | 26.1 |
| Go, fixed window and 4 KiB buffers | 144 | 85.7 | 4,685 | 249.6 | 23.9 |
| Bun AOT, `Track` | 144 | 85.9 | 4,695 | 249.7 | 45.3 |
| Bun AOT, HTTP/2 JSON | 365 | 85.9 | 4,847 | 167.2 | 38.8 |

**One tracker per process:** a separate trial sent ten readings ten seconds
apart without interruptions. Each process opened one socket. All nine reused
readings cost 144 bytes apiece on both Bun and tuned Go streams. At
the end, process RSS was **14.4 MiB for tuned Go and 40.0 MiB for Bun**.
This makes Go worth a trial on a memory-constrained Linux unit. Those
figures include each test program and its libraries. The trial used
Linux x64 and did not measure GPS acquisition, battery life or a phone
app. A sixth client using Bun `fetch` with JSON averaged 975 bytes on
reuse (458 up, 517 down), versus 366 for Bun's explicit HTTP/2 client.
The JSON library and connection settings also affect the result.

**1,000 trackers per process:** compare just tuned Go and Bun `Track`
with one socket per tracker. Spread starts across eight seconds and
send three times at ten-second intervals with the same delay. All
6,000 readings matched SQLite. Both streams still used **144 bytes**
per reused fix and receipt. The slower reused p95 was 83.8 ms for Go
and 84.1 ms for Bun. The sender processes ended at 92.2 and 103.2 MiB
RSS respectively. The single-device memory difference does not scale
linearly. A [gateway sharing sockets](#more-gps-streams-behind-one-gateway)
has a different memory profile.

**How often does the modem reconnect?** With one fresh connection per
six readings (one minute), the Go measurements imply about 901 bytes
per fix for tuned streaming and 1,126 for JSON, a **20%** saving. With
a fresh connection every time, the saving falls to **7%**. Estimate
`(reopened + (readings − 1) × reused) / readings`. This assumes one
successful exchange per fix. Failed attempts, retries and TLS session
resumption change the cost.

**Lost uploads and replies:** across the 10- and 100-device groups the
clients attempted 5,500 sends for 4,400 distinct fixes. The relay caused
1,100 intentional timeouts. For all 550 lost replies SQLite already held the reading and
the retry returned `DUPLICATE`. For all 550 lost uploads the previous
position remained intact and the retry returned `ACCEPTED`. Every
device then reported a new position. The test used temporary credentials
and controlled interruptions. A real modem may take longer to detect
failure, restore service or establish a new connection.

#### How to repeat the comparison

1. Use the [temporary mTLS sites](../tools/mtls-smoke.py) and the
   [Go settings above](#flow-control-on-a-dedicated-tracker). Run one
   process per client configuration, all sharing the four-CPU, 8 GiB
   group with the relay and server. Use a different token and one
   independent connection for every simulated device. Keep device IDs
   nine ASCII bytes long; the earlier Go run used variable lengths.
2. Compile the [Bun gRPC sender](../backend/src/gps-client.ts) with
   `bun compile` and create one `gateway` per device for this comparison.
   Use `@grpc/grpc-js` 1.14.7. For an HTTP/2 JSON control, use one
   `node:http2` session per device on Bun and one `http.Transport` on
   Go. The [simulator](../backend/src/simulator.ts) normally uses
   `fetch` and can pool requests across devices.
3. Give each process a separate loopback TCP relay to the same hardware
   site. Forward the encrypted bytes unchanged, delaying each direction
   independently by 40 ms. Count both directions, including TLS and
   HTTP/2 control traffic. The 80 ms round trip applies to forwarded
   data. TCP setup, loss recovery and packet headers on the local
   sockets do not model a cellular network.
4. Send a new capture every ten seconds, spreading each group across
   2.2 seconds of that interval. Follow the initial report with two
   on the same connections, then force fresh connections for each of
   the next two. Time from preparing the fix to decoding its receipt.
   Check the connection count and SQLite after each round.
5. On established sockets, suppress replies during one round and uploads
   during the next. Allow four seconds for a reply. For each fault the
   test driver reconnects and retries the identical reading once, 7.05 s
   after the scheduled send. Verify the capture time, coordinates, speed,
   heading and `quick_check`. A duplicate must preserve the original
   server receipt time. Send a final fresh fix on the recovered stream.
   The driver controls retries here; the staging simulator normally
   proceeds to its next scheduled reading. See also the
   [compiled worker recovery check](verification.md#gps-sender-comparison--27-december-2026).

## Increasing riders and GPS together

Repeat through the deployment proxy with browser encodings, 50 groups
of uploads, and a full warmup per rider. One upgrade from 300 to 2,000
devices changes bandwidth far more than latency. Each 2,000-device row
includes 4,000 accepted reports in addition to the reads.

| Riders | GPS | GET p95 / p99 ms | POST p95 / p99 ms | Body Mbit/s | Bun / Caddy CPU % |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2,500 | 600 | 1.34 / 1.74 | 3.34 / 4.72 | 22.84 | 6.0 / 24.5 |
| 5,000 | 1,000 | 1.18 / 1.74 | 4.37 / 7.90 | 75.46 | 8.5 / 30.9 |
| 10,000 | 2,000 | 1.16 / 2.20 | 5.51 / 16.76 | 291.49 | 11.6 / 45.5 |
| 15,000 | 2,000 | 1.06 / 2.29 | 7.66 / 15.32 | 434.66 | 13.2 / 58.2 |
| 20,000 | 2,000 | 1.05 / 2.21 | 7.23 / 15.38 | 578.58 | 14.1 / 65.7 |
| 25,000 | 2,000 | 0.97 / 2.10 | 5.85 / 14.18 | 729.61 | 14.3 / 71.5 |
| 30,000 | 2,000 | 0.96 / 1.89 | 5.14 / 14.88 | 873.62 | 15.4 / 77.7 |

The seven rows completed 430,000 updates and 23,200 uploads with no
errors, misses or throttling. The slowest steady read took 23.87 ms,
the slowest upload 31.31 ms. The peak for the whole group was 141 MiB.
At 30,000 the server and proxy together used less than one CPU equivalent
while response bodies alone exceeded 87% of a 1 Gbit/s link. The link
budget rules out that rate with the chosen headroom.

### A minute of uninterrupted updates

Use `https-minute` with the same warmup. First compare operating points
near the smaller link's budget with the original full JSON at startup.
Devices remain active throughout. These trials do not test multi-day
stability.

| Riders | GPS | GETs | POSTs | GET p95 / p99 ms | POST p95 / p99 ms | Body Mbit/s | Peak MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 60,000 | 300 | 720,000 | 1,800 | 0.88 / 1.24 | 2.35 / 3.28 | 305.84 | 149 |
| 10,000 | 2,000 | 120,000 | 12,000 | 0.93 / 2.78 | 6.93 / 19.50 | 293.94 | 136 |
| 120,000 | 300 | 1,440,000 | 1,800 | 1.13 / 2.20 | 1.95 / 4.48 | 611.82 | 186 |
| 20,000 | 2,000 | 240,000 | 12,000 | 1.03 / 1.98 | 5.88 / 10.18 | 589.48 | 147 |

All 2.52 million timed reads were incremental. Every upload succeeded,
every device advanced and the four databases passed the final audit.
The two larger trials used 243% and 104% group CPU respectively, with
no throttling. At 120,000 the Bun / Caddy / driver split was 25.6% /
176.1% / 41.8%. The slowest measured GET took 15.29 ms in that run.
At 20,000 / 2,000 the slowest GET took 20.75 ms. Across the four trials
the slowest upload was 43.72 ms. All four oldest observed fixes were
between 10.80 and 11.01 seconds old.

Repeat the two largest cases with the compact web format. The first
five seconds required 1.48 and 1.46 Gbit/s of bodies on loopback. All
**1,680,000 incremental reads and 13,800 uploads** then completed, with
no misses, throttling or timestamp discrepancies in either run.

| Riders | GPS | GET p95 / p99 ms | POST p95 / p99 ms | Body Mbit/s | Group CPU %, initial / timed | Peak MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 120,000 | 300 | 1.18 / 2.44 | 2.19 / 5.80 | 619.70 | 284 / 250 | 214 |
| 20,000 | 2,000 | 1.00 / 1.86 | 5.71 / 16.53 | 588.26 | 117 / 102 | 145 |

At 120,000, Bun used 25.62%, Caddy 181.13% and the driver 43.63% during
the minute. At 20,000 the split was 13.60% / 64.40% / 23.65%. The oldest
sampled fixes were 11.00 and 10.83 s old. Compact initial responses
reduce the cost of entering and rejoining; the steady format is unchanged.

### Riders and a streaming GPS gateway

The [gateway](../backend/src/gps-client.ts) shared the test driver's
budget with the riders. The compiled server, SQLite and Caddy were in
the same four-CPU, 8 GiB group. Start one authenticated `Track` stream
per moving vehicle, with up to 64 streams per gRPC client. Compare
`https-mtls` (JSON using Bun `fetch`) and `https-grpc` (`Track`).
Both use the two Caddy sites, one temporary client identity and a
different token per device. In both, stagger individual devices over
ten seconds. The earlier `https` tests used groups of uploads.

Request a full live fleet per rider during the initial five seconds, then
poll over shared HTTPS connections for 20 seconds. Report GPS latency
through the reply, including checking its result. The CPU columns
are percentages of **one core**. Peak memory covers the whole group.
The drivers use different HTTP clients and connection pools, so use
the [matched Go clients](#gps-over-grpc-or-json) for a wire comparison.

| Riders | GPS | Upload | Read / GPS p95 ms | Bun / Caddy / driver CPU % | Peak MiB |
| ---: | ---: | --- | ---: | ---: | ---: |
| 10 | 300 | JSON | 5.25 / 2.87 | 2.60 / 3.05 / 1.85 | 138 |
| 10 | 300 | Track | 6.12 / 2.29 | 2.80 / 2.00 / 2.75 | 130 |
| 100 | 300 | JSON | 2.76 / 2.78 | 2.60 / 3.95 / 2.15 | 128 |
| 100 | 300 | Track | 3.04 / 2.54 | 2.95 / 3.15 / 3.20 | 138 |
| 1,000 | 300 | JSON | 1.72 / 2.33 | 4.25 / 13.40 / 5.25 | 130 |
| 1,000 | 300 | Track | 1.87 / 2.10 | 5.05 / 15.20 / 7.65 | 144 |
| 10,000 | 300 | Track | 0.99 / 1.40 | 9.35 / 37.80 / 14.20 | 168 |
| 20,000 | 300 | Track | 0.91 / 1.37 | 12.35 / 61.30 / 19.20 | 182 |
| 60,000 | 300 | Track | 0.93 / 1.41 | 19.85 / 111.89 / 30.65 | 212 |
| 1,000 | 2,000 | JSON | 1.66 / 1.99 | 9.10 / 16.05 / 7.60 | 133 |
| 1,000 | 2,000 | Track | 1.87 / 1.71 | 9.90 / 13.30 / 9.85 | 412 |
| 6,000 | 2,000 | Track | 1.21 / 1.22 | 13.05 / 33.80 / 18.55 | 491 |
| 20,000 | 2,000 | Track | 0.94 / 1.09 | 17.45 / 65.85 / 28.55 | 549 |

Those 13 trials completed **480,880 incremental reads and 21,400
reports**. There were no missed slots, failed requests or throttled
periods. Every device moved forward in the public feed and each final
timestamp matched SQLite. At 20,000 / 2,000 the timed rider bodies
alone required 575.63 Mbit/s. The initial five seconds required
1.47 Gbit/s. These are loopback throughput checks.

**One minute with the larger fleet.** With `https-grpc-minute`,
**20,000 rider feeds and 2,000 streams** completed all 240,000 incremental
reads and 12,000 uploads. Read p95 / p99 was 0.97 / 1.84 ms and GPS p95 /
p99 was 1.10 / 2.24 ms. Bun / Caddy / driver CPU was 17.67 / 69.08 /
28.42%. The group peaked at 540 MiB without throttling. End-of-window
RSS was 103 / 363 / 148 MiB respectively. Each device advanced, the
oldest fix observed was 11.003 seconds old and every final capture
matched SQLite. The rider bodies used 585.74 Mbit/s.

The first **120,000 / 300** attempt stopped in the initial wave.
The 512-job queue filled and 21 requests missed their slots. Just
588 reads completed in 60.42 ms, with no HTTP errors or dispatch
delays above 100 ms. At 24,000 requests per second, 21.3 ms with no
completions can fill the queue. This failure came before steady polling.

To separate connection setup, run `https-grpc-preconnect`, then try
a smaller cold start. Each passing row still includes one full initial
read per rider, followed by four updates. A dash means the client made
no preparatory health requests. No rider traffic was rate-limited.

| Riders / 300 GPS | Prepare TLS pool ms | Peak jobs, initial / timed | Read / GPS p95 ms | Timed body Mbit/s |
| ---: | ---: | ---: | ---: | ---: |
| 60,000 | 26.55 | 48 / 95 | 0.91 / 1.36 | 291.22 |
| 100,000 | 21.74 | 163 / 247 | 1.01 / 1.58 | 489.68 |
| 120,000 | 34.03 | 148 / 340 | 1.17 / 1.89 | 588.05 |
| 80,000 | — | 445 / 136 | 0.89 / 1.44 | 389.72 |

These four runs completed 1,440,000 updates and 2,400 uploads without
misses or throttling. The **100,000** cold attempt filled the queue again:
515 completed reads, 21 missed slots and no HTTP errors or late dispatches
in 46.86 ms. Preparing the pool changed the startup outcome at both
100,000 and 120,000. It cannot prepare a real rider's connection. The
120,000 full fleets still used **1.50 Gbit/s** on loopback. Keep the
[host targets](#sizing-a-service) based on measured link and recovery
costs.

**One-minute confirmation.** With `https-grpc-preconnect-minute`,
the 96 health requests took 44.50 ms. The 120,000 full reads followed
over five seconds, using 1.49 Gbit/s for bodies alone. During the next
minute all **1,440,000 incremental reads and 1,800 receipts** passed.
The read p95 / p99 was 1.40 / 6.45 ms and GPS p95 / p99 was 1.98 /
4.41 ms. Rider bodies used 613.75 Mbit/s. The group peaked at 292 MiB
and averaged 255.53% CPU during the minute. There was no throttling
or missed work. All 300 capture times matched SQLite. This confirms
the polling rate with prepared connections. The two failed cold starts
above still matter for service restarts.

### More GPS streams behind one gateway

Hold the active rider population at 1,000. Use the same moving fleet
and ten-second cadence. The capacity driver uses the gateway library
directly; the standalone staging executable limits its input to 2,000
devices. A stream remains open between reports, whereas JSON requests
can reuse the same pool of sockets across vehicles.

| GPS | Upload | Read / GPS p95 ms | Bun / Caddy / driver CPU % | End RSS MiB in that order | Peak MiB |
| ---: | --- | ---: | ---: | ---: | ---: |
| 5,000 | JSON | 1.32 / 1.46 | 13.70 / 20.05 / 10.90 | 98 / 54 / 107 | 175 |
| 5,000 | Track | 1.43 / 1.18 | 15.45 / 15.55 / 12.20 | 134 / 544 / 201 | 787 |
| 7,500 | Track | 1.83 / 1.42 | 20.20 / 19.25 / 14.30 | 209 / 671 / 269 | 1,065 |
| 10,000 | Track | 1.79 / 1.44 | 22.85 / 20.90 / 15.75 | 213 / 895 / 312 | 1,328 |
| 10,000 | JSON | 1.41 / 1.48 | 20.55 / 27.10 / 17.30 | 135 / 55 / 171 | 260.5 |

At the **10,000-stream test limit**, 157 gRPC clients carried the
device streams. The server acknowledged 20,000 fixes in 20 seconds
while riders received 4,000 incremental replies. All 10,000 final
timestamps matched SQLite. Read and GPS p99 rose to 12.24 and
13.02 ms. Rider responses averaged 82,410 bytes per update and
215,121 per initial read. For 1,000 riders entering over five seconds,
the initial response bodies alone required 344 Mbit/s. Verify the
intended handset can render that fleet before planning a deployment.

All five rows passed **20,000 updates and 75,000 uploads** with no
throttling. The largest memory difference was at the proxy. Caddy used
895 MiB of RSS for 10,000 streams versus 55 MiB for pooled JSON. The
GPS p95 difference was only 0.04 ms. For a gateway with cheap bandwidth
and limited host memory, pooled JSON is a good choice. For a tracker
with a metered radio,
[bytes on a dedicated connection](#flow-control-on-a-dedicated-tracker)
may be more important.

### Individual connections for both riders and trackers

To measure socket costs, combine the [Go HTTP/2 riders](#separate-http2-connections)
and the [Go GPS client](#flow-control-on-a-dedicated-tracker) against
one compiled live server and the two Caddy sites. Use fresh processes
for each row. The server, proxy, both generators, Python supervisor
and file cache all share the same four CPU equivalents and 8 GiB.
Use two Go schedulers per Go process. Keep the 16,384 descriptor limit
per process and stop a trial at 3,000 MiB of combined memory.

1. Open one mTLS connection and one `Track` stream per device over ten
   seconds. Use the fixed window and 4 KiB buffers. Keep reporting every
   ten seconds with a new capture time. Each unit stays at a fixed point
   along its route. Compare every receipt and every stored fix and run
   SQLite `quick_check` after each ten-second window.
2. After the first GPS window, introduce riders evenly over the stated
   interval. Give each rider a separate TLS connection and require
   HTTP/2, a compact full fleet and the expected vehicle count. Then
   request gzip updates every five seconds on the original connection.
   Verify each base cursor and reject any unexpected full replacement.
3. Once all riders have connected, keep them polling for three more
   cycles. Check for successful half-close of every GPS stream and
   verify the final fleet size. The table gives p95 for the first GET
   and those last three cycles, then the highest GPS p95 and highest
   group CPU percentage in any ten-second window with riders. CPU is
   relative to one core. Peak includes startup and client memory.

| Riders | GPS | Rider ramp s | First GET ms | Update ms | GPS ms | CPU % | Peak MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 300 | 5 | 12.93 | 5.10 | 2.08 | 6.6 | 149 |
| 100 | 300 | 5 | 6.88 | 2.35 | 1.96 | 11.1 | 164 |
| 1,000 | 300 | 5 | 4.20 | 1.47 | 1.58 | 37.4 | 339 |
| 1,000 | 2,000 | 5 | 2.98 | 1.47 | 1.32 | 44.9 | 853 |
| 3,000 | 2,000 | 5 | 4.54 | 1.52 | 1.55 | 98.0 | 1,297 |
| 6,000 | 2,000 | 5 | 3.48 | 1.08 | 1.14 | 120.6 | 1,896 |
| 5,000 | 300 | 5 | 4.48 | 1.12 | 1.47 | 100.3 | 1,003 |
| 10,000 | 300 | 15 | 3.59 | 1.10 | 1.39 | 110.9 | 1,818 |
| 1,000 | 3,000 | 5 | 3.91 | 1.56 | 1.42 | 54.4 | 1,100 |
| 1,000 | 5,000 | 5 | 4.96 | 1.73 | 1.45 | 71.9 | 1,636 |

Across ten runs the clients verified **28,110 initial reads, 94,331
updates and 46,800 GPS receipts**. There was no CPU throttling. At
**5,000 trackers**, the first GPS window alone used 104% CPU for the
group, with a 4.13 ms p95 for the first reading and its connection.
The two subsequent windows with riders used 72% and 57%. Each warm
exchange averaged 97.8 bytes up and 45 down.

With **6,000 riders and 2,000 trackers**, all 18,000 timed updates
reused their original HTTP/2 connections and all 6,000 fixes matched
SQLite. The group peaked at 1,896 MiB. With **10,000 riders and 300
trackers**, the slowest update took 102 ms despite the 1.10 ms p95.
The first attempt at that size had a counting error in the test:
during a 15-second ramp, 6,667 plus 3,334 returning readers made
10,001 early requests. The test expected 10,000 and stopped before
checking stream shutdown. The table uses a fresh run with the count
derived from each request's scheduled time.

These are individual loopback connections using one test gateway
certificate and distinct device tokens. They omit cellular delays,
changing route positions, cold page downloads, fleet edits and link
shaping. Use the moving fleet and [recovery trials](#limiting-outbound-traffic)
to size the link.

The [nginx and Caddy repeat](benchmarks/iterations.md#one-connection-per-rider-and-tracker)
also passed at 10,000 / 300 and 6,000 / 2,000. Each used a 15-second
rider ramp. The group peaked at 1,375 and 1,349 MiB respectively.
The [nginx-only runs](benchmarks/nginx.md#individual-connections) used the
same client settings and reached 1,434 and 1,271 MiB respectively. The
GPS client received 80 bytes per fix on a warm stream, up from 45.

## Lossless feed experiments

[Replay](../tools/benchmarks/replay.ts) starts from 22 December 2026 at
03:15 UTC, advances one half of the fleet per five-second step with 25
capture offsets, builds five minutes of traffic and measures 60 further
updates. Each reconstruction is compared with a fresh complete snapshot
including headings, traffic, times and coordinates. Cursor UUIDs cause
small differences in compressed size. Averages in bytes:

| GPS | Full gzip | First delta gzip | Columns gzip | Columns Brotli 5 |
| ---: | ---: | ---: | ---: | ---: |
| 300 | 14,023 | 5,054 | 3,717 | 3,643 |
| 2,000 | 79,807 | 27,529 | 18,419 | 17,938 |

The [second format](architecture.md#caching-and-drawing) initially saved
26.5% and 33.1% respectively on gzip. It sends differences from each
vehicle's last confirmed reading. Arrays group similar values. It retains
the original coordinates exactly, including the least significant bit.
The [tests](../backend/test/feed.test.ts) also cover withdrawals, traffic
expiry without motion, scheduled dwell, changed assignments and clock jumps.

There is a small processing cost. In this replay the first uncompressed
update, including a new snapshot and body construction, took 1.02 → 1.10 ms
median at 300 and 3.27 → 3.41 ms at 2,000. Parsing and restoring it in Bun
took 0.111 → 0.141 and 0.431 → 0.459 ms. At 250 kB/s, saving 9,110 bytes
alone is about 36 ms less download time. Measure on the handset too;
these isolated decoder timings exclude React and painting.

Before choosing JSON, compare 30 frames after the same warmup. A binary
prototype stored nine 64-bit values per changed row, grouped by column and
byte position, with JSON metadata. At 300 devices, gzip averaged 5,037
bytes for absolute binary vs 4,989 for ordinary JSON rows. Relative binary
gave 3,837; relative JSON rows 3,675; relative JSON columns 3,569. Encoding
the coordinate differences as base-36 strings grew that to 3,643. At 2,000
devices relative columns averaged 17,771 vs 18,366 for relative binary.
The shipped version keeps explicit field names, directions and booleans.
The browser can use its existing JSON parser.

### Compression and traffic detail

Repeat the first 30 mature frames with each compressor on the same
column data. Bytes are means; compression times are medians in µs.
Each encoding is built once for a shared response.

| Encoder | 300 GPS bytes / µs | 2,000 GPS bytes / µs |
| --- | ---: | ---: |
| gzip 1 | 3,883 / 20 | 19,408 / 73 |
| gzip 4 | 3,657 / 24 | 18,412 / 160 |
| gzip 9 | 3,636 / 33 | 18,318 / 343 |
| Brotli 4 | 3,638 / 24 | 18,251 / 106 |
| Brotli 5 | 3,584 / 35 | 17,933 / 144 |
| Brotli 8 | 3,567 / 37 | 17,709 / 181 |
| Brotli 11 | 3,261 / 320 | 16,450 / 1,358 |
| Zstandard 3 | 3,787 / 17 | 18,940 / 66 |
| Zstandard 15 | 3,524 / 123 | 17,826 / 579 |

Keep gzip 4 and Brotli 5 on demand. Zstandard 3 reduced CPU but increased
size and would require another negotiated cache entry. Brotli 11 saved
about 8–9% but delayed the first response and other work on the same
event loop. The [follow-up](benchmarks/iterations.md#shared-compression)
tested background compression after the first readers had their responses.

A single changed road section previously resent every observed speed for
its route and direction. Sending just that section brought gzip to
3,215 / 17,579 bytes and Brotli to 3,162 / 17,135 on this sample. Further
scaling speeds into tenths saved only 12–21 bytes. Keep speeds as public
numbers. Removing traffic altogether would break predictions. Check the
[section expiry test](../backend/test/feed.test.ts) before changing this
format, including zero speed and unchanged vehicles.

The maintained 60-frame replay with both changes gave these final results.
All 242 reconstructed snapshots (including both warmups) matched. The
replay also checked 23,000 new reports per storage type. Relative to the
first incremental format this saves **35.8% and 36.1%** on gzip. Relative
to a full fleet it saves **76.9% and 78.0%**.

| GPS | Plain bytes | gzip 4 | Brotli 5 | Build p50 ms | Restore p50 ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | 9,478 | 3,244 | 3,191 | 0.69 | 0.091 |
| 2,000 | 57,639 | 17,585 | 17,131 | 2.49 | 0.373 |

Mixed-version testing caught a tooling problem: a new decoder blindly
echoed an old cursor and rejected 22 responses. The driver now shares the
browser's [version check](../packages/transit/src/feed.ts). With no matching
version, the client requests complete snapshots. Rebuild site and server
together to benefit from the bandwidth saving. The corrected mixed-version
repeat passed 400 full reads and 600 uploads with zero deltas.

### A smaller full fleet

A compact incremental response cannot help the first visit, an expired
cursor or an operator edit. The 50,000-device warmup failure exposed the
cost of repeating road speeds and field names on every row. Test a
self-contained response with absolute coordinate columns, signed capture
ages, millimetre offsets, one speed table per visible direction and sparse
departure times and public suggestion links. Require exact reconstruction.
Clients opt in with `Aayo-Full: columns-v1`. A request with no headers
still returns the original JSON. Both representations share the same
cursor, ordered rows, withdrawal rules and `no-store` policy.

For the prototype, time JSON generation including the column conversion,
then compress the same bytes and separately measure decoding and restoring
the public objects in compiled Bun. Alternate the order; use 30 mature
frames at 300 and 2,000 devices. To bound the largest test use four
warmup steps and six measured frames. These are medians, **original →
compact**, in ms, excluding the SQLite query.

| GPS | JSON and UTF-8 | gzip 4 | Brotli 5 | Decode and restore |
| ---: | ---: | ---: | ---: | ---: |
| 300 | 0.22 → 0.17 | 0.16 → 0.10 | 0.21 → 0.11 | 0.11 → 0.10 |
| 2,000 | 2.07 → 0.86 | 0.84 → 0.37 | 1.74 → 0.49 | 1.01 → 0.57 |
| 40,000 | 47.74 → 18.89 | 15.77 → 5.41 | 32.45 → 7.81 | 23.13 → 10.72 |
| 50,000 | 55.34 → 27.91 | 19.78 → 6.64 | 40.83 → 9.60 | 29.89 → 12.00 |

Use `bun run capacity:replay` to compare all three formats on the same
data. The maintained replay checks both the cold and returning reader
against a fresh database snapshot at every step. The 60 mature frames
per fleet gave these mean body sizes in bytes:

| GPS | gzip original / compact / update | Brotli original / compact / update |
| ---: | ---: | ---: |
| 300 | 14,023 / 9,725 / 3,244 | 12,514 / 9,203 / 3,191 |
| 2,000 | 79,807 / 51,159 / 17,585 | 65,131 / 46,968 / 17,131 |

That cuts the initial Brotli response by **26.5% and 27.9%**. A compact
full fleet at 2,000 devices takes about 188 ms of transfer at 250 kB/s
versus 261 ms originally, before radio latency, decoding and painting.
The update needs about 69 ms. The [shared decoder](../packages/transit/src/feed.ts)
also accepts ordinary full responses, including an empty fleet.

The web decoder adds a small first-load cost. Sum the `app` script,
`queries` script and `app` stylesheet in a saved web build just before
the feed work and the current build. Compress each as served (Brotli 11
for `app`, quality 5 for `queries`; gzip 4 for either). The totals went
from 605,332 to 607,689 raw bytes, 189,396 to 190,787 gzip and 162,987
to 163,883 Brotli. The additional **896 Brotli bytes** cost less than
the 3,311 saved on one mature 300-vehicle full fleet. With no active
vehicles there is no live payload saving to offset the script increase.

### Retest with compact full fleets

Rebuild both binaries and the site. Start at 10, 100 and 1,000 readers
with 300 GPS in groups. Keep 1,000 readers and use `spread` with larger
fleets, including the failed 50,000-device case. Every rider downloads a
complete fleet before measurement. All seven rows passed without dropped
work, HTTP failures, throttling or audit differences. Sizes are means for
short runs on new databases, with gzip on direct HTTP.

| Riders | GPS | Bytes full / update | GET p95 ms | POST p95 ms | Peak jobs warm / timed | Body Mbit/s |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 300 | 8,029 / 3,107 | 4.38 | 3.94 | 7 / 7 | 0.05 |
| 100 | 300 | 8,025 / 3,092 | 2.47 | 3.43 | 7 / 7 | 0.49 |
| 1,000 | 300 | 7,910 / 3,091 | 0.83 | 3.05 | 7 / 7 | 4.94 |
| 1,000 | 2,000 | 49,170 / 18,583 | 0.85 | 1.24 | 3 / 7 | 29.73 |
| 1,000 | 10,000 | 232,502 / 85,858 | 0.67 | 0.70 | 29 / 26 | 137.37 |
| 1,000 | 40,000 | 884,211 / 324,797 | 24.47 | 23.43 | 261 / 298 | 519.64 |
| 1,000 | 50,000 | 1,094,655 / 403,080 | 43.82 | 44.13 | 502 / 460 | 644.86 |

The ten-rider p95 still varies. Of 40 requests, **24** were the first
completed read of their response, at 4.65 ms p95. The other 16 took
1.25 ms p95. At 100 readers the first group was 32 of 400; at 1,000 it
was 27 of 4,000. The latter's first and repeat p95s were 2.71 and
0.82 ms. Report both: the population p95 can fall just because a rebuild
affects fewer than 5% of requests. Increasing the number of clients also
keeps the processes busier between polls.

At 40,000 devices warmup GET p95 fell from 76.22 to 43.37 ms. At
50,000 the initial wave peaked only **ten jobs below the stop limit**.
It completed 100,000 measured uploads, 4,000 incremental reads and all
50,000 timestamp checks. POST p99 was 82.57 ms and maximum 96.53 ms.
The oldest sampled fix was 11.036 s. The service issued 123.71 MB of
writes and the kernel accounted for 127.94 MB. Combined memory peaked
at 929 MiB and service / generator CPU reached 41.6% / 24.0% on average.
Those 1,000 first loads alone would require **1.75 Gbit/s** for five
seconds. At 250 kB/s the first 1,094,655-byte fleet takes 4.38 seconds
to transfer, before downloading the site or drawing the map. Stop here:
another 50,000 run could miss a slot, and this payload is already too
large for a lightweight whole-fleet phone map. The pilot's 42 routes
are an artificial concentration of this many devices.

### Refreshing a visible map

Repeat the [Chromium phone test](performance.md#visible-map-updates) with
the current compiled demo service. Use a 390 × 844 touch viewport at 2×
scale, 4× CPU slowdown, 100 ms latency, 250 kB/s down and 125 kB/s up.
Set `SIM_GPS_PERCENT=100`, `SIM_GAPS=0` and `SIM_FLEET` to the stated
size. The background driver requests five live reads every 25 ms, rotating
through 1,000 cursors. Give both browser builds the same server binary.
The saved build predates the feed and board changes. Run the current
build at 300 and 2,000, then the saved build in reverse order, then the
current build again in that order. Each run gets a fresh browser context
and server with independently moving vehicles.

Use Resource Timing `encodedBodySize` and `duration` for the first live
GET and the median of the next three. All responses used Brotli. The
current browser requested `columns-v1` throughout and sent the last base
on each update. The last column is the longest animation-frame interval
overlapping the 450 ms following any of those three updates.

| GPS | Web build | First GET bytes / ms | Update bytes / ms | Longest frame interval ms |
| ---: | --- | ---: | ---: | ---: |
| 300 | Saved | 9,876 / 231 | 10,120 / 149 | 17 |
| 300 | Current | 7,282 / 210 | 3,011 / 119 | 17 |
| 300 | Current repeat | 7,370 / 211 | 3,008 / 119 | 17 |
| 2,000 | Saved | 61,544 / 806 | 66,155 / 367 | 33 |
| 2,000 | Current | 44,003 / 599 | 18,362 / 179 | 17 |
| 2,000 | Current repeat | 44,128 / 590 | 18,324 / 179 | 17 |

At 2,000 GPS the median transfer saved ~47.8 kB. At the imposed rate
that accounts for about 191 ms, close to the 188 ms measured improvement.
The page had six to ten marker elements in view. Each run triggered
marker animations and retained the selected vehicle through one further
refresh. All six ran at about 60 animation callbacks per second with
no page errors or frame intervals over 50 ms in the observation windows.
The server still sends all positions for search and journey planning.
The number of pins drawn depends on the viewport and zoom.

**When the first marker appears.** Checking the clock after Playwright
reported a visible marker was noisy: at 300 GPS the saved build read
1,583 ms, the current one 1,689 and 1,589 ms. That method includes the
delay until the test notices the element. Repeat with a `MutationObserver`
installed before navigation. Record the first `.stop-head h1` and
`.map-bus` insertion, then the second animation callback after insertion.
These are approximations for seeing the board and map on screen.

Keep one compiled demo service per web build on separate loopback ports
with in-memory SQLite, the same moving fleet sizes and a separate 200
GET/s background load per service. Use the same phone and network
throttling. Run six pairs of fresh Chromium contexts per fleet size,
reversing build order every pair. Check a complete first fleet and
Brotli in all 24 contexts. These are medians, **saved → current**, in
ms from navigation:

| GPS | First live response end | App script end | Stop heading | First marker | Two callbacks later |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | 667 → 632.5 | 1,214 → 1,190.5 | 1,330.5 → 1,307 | 1,456 → 1,428.5 | 1,490.5 → 1,462.5 |
| 2,000 | 1,273.5 → 1,034.5 | 1,485.5 → 1,396.5 | 1,630.5 → 1,523 | 1,748.5 → 1,638.5 | 1,793.5 → 1,689.5 |

The current marker arrived earlier in all six pairs at each size,
by 12–59 ms and 90–122 ms respectively. At 2,000 vehicles the first
live body fell from 65,420 to 44,471 bytes at the median. The script,
catalogue and map share the download path, so the live GET time alone
does not predict first paint. Real hardware, cellular scheduling and
longer sessions still need testing.

### Polling versus a persistent stream

Repeat the [stream experiment](performance.md#polling-sse-and-post)
with the final 300-device payload. Average bytes per update on the
60 mature frames: 3,243 for gzip GET, 3,189 for Brotli GET, 9,528 for
plain SSE and 2,741 with continuous gzip 4 and a sync flush per event.
Check decompression against all original events. Start a new gzip stream
and include a full fleet every 30, 60 or 300 seconds and those averages
become 4,741, 3,732 and 2,925. These are framing and compression tests,
without TLS or a running SSE proxy.

With compact full fleets the repeat gave 2,739 bytes per continuously
compressed event and 4,010 / 3,370 / 2,855 bytes at those reconnect
intervals. A one-minute full reconnect still costs more than a warm GET
in this body comparison. A resumed stream that avoids a full fleet could
change the result.

Retain polling. It has a bounded response, a natural pause when hidden,
and explicit recovery after a dropped connection. With a mostly stable,
always-visible population, test multiplexed SSE on the intended proxy,
including resume IDs, a bounded slow-client queue and immediate removal
on withdrawal. WebSockets add a bidirectional channel where the current
rider needs only a read. GPS senders need independent authenticated
acknowledgements, retry and quality handling. POST serves that role and
allows future native clients to use the same protocol.

## What writes to SQLite

The [ingest transaction](../backend/src/fleet.ts) reads the credential,
assignment, revision and previous fix under the write lock. Every accepted
new report replaces one `fixes` row. Eligible consecutive observations
also update one directed `traffic` aggregate. Exact retries change neither.
There is no per-report event log. A rider's normal live GET writes no rows.
The first GET after the shared snapshot expires reads current positions and
two five-minute traffic buckets. The rest reuse the assembled result.

Compare the two compact [minute trials](#a-minute-of-uninterrupted-updates).
At 120,000 readers and 300 devices the service issued 4.01 MB of writes;
at 20,000 readers and 2,000 devices it issued 23.90 MB. The latter
processed one sixth as many rider GETs and 6.67 times as many uploads.
Kernel write accounting was about 68 and 404 kB/s respectively.
Overwrite volume is different from retained size: the database files
themselves were ~0.25 and 1.12 MB plus the current WAL. Both were new
files with little history.

Vehicle edits, device rotation, pairing redemption and operator events
are separate, occasional writes. Account changes, saved preferences,
community proposals and encrypted suggestions are user actions. Short-lived
credentials use connection-local tables; browser sessions live in memory.
Location and message cleanup runs periodically. The load mix exercises
GPS, public browsing and setup. It does not measure a registration rush.
The [session store](../backend/src/auth.ts) holds up to **4,096 signed-in
sessions** in one process, evicting the oldest at capacity. Public
refreshes require no login. A 20,000-connection trial says nothing about
20,000 simultaneous accounts. Size a signed-in service separately and
include password hashing, preference writes, login limits and session
expiry. Keep the existing account and device protections.

### Isolate storage

`bun run capacity:replay` seeds one fix per driver. Advance 50 groups every
ten simulated seconds, replay 500 groups, read a complete snapshot after
every fifth group and repeat against a fresh WAL file. The file and
in-memory SQLite runs must end with equal public fleets and sample counts.
JSON validation and token hashing are separately timed probes; the real
write still verifies the token. Batch time includes projection,
authentication, section updates, savepoints, commit and promise completion.
The in-memory case retains SQL and all application work. Subtracting its
timing from WAL is only an indication of storage overhead.

| GPS | New fixes | Traffic samples | Batch | RAM p50/p99 ms | WAL p50/p99 ms | WAL snapshot p50 ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | 3,000 | 2,516 | 6 | 0.110 / 0.161 | 0.118 / 0.386 | 0.277 |
| 2,000 | 20,000 | 16,934 | 40 | 0.725 / 1.337 | 0.771 / 12.133 | 1.695 |

With 2,000 devices the file-backed run measured median validation at 0.65 µs,
the token digest at 0.25 µs and the recent traffic query at 310 µs.
`wchar` rose by 37,103,688 bytes before the final checkpoint. At ten-second
intervals, 200 new fixes/s leave ample time between groups here. Slow
checkpoints explain occasional outliers. Public snapshot work at most once
per second cannot explain a linear increase in CPU with rider count.
The maximum at 300 was 12.14 ms, despite the 0.386 ms p99. The public
snapshot checksums were `d2e06173d1454b1e` and `b08838d4080c4e08`
respectively on both storage types, unchanged by the row mapping.

### Fourteen days of section history

To check the cost of old traffic separately, use 2,000 current positions
and a 4 KiB-page in-memory database. In a temporary table enumerate each
`(route, direction, section)` for both directions and consecutive stops.
There are 994 such keys on the pilot. Insert all keys in every five-minute
bucket for the current network, newest first, using 150 metres, 36,000 ms
and four samples per key. Compare two buckets, 400 buckets, then 4,034
buckets. This is intentionally denser than real service. For each size
discard ten runs and take 50 timings with a frozen clock:

| Rows | SQLite page bytes | `conditions` p50 / p95 ms | Snapshot p50 / p95 ms |
| ---: | ---: | ---: | ---: |
| 1,988 | 1,175,552 | 0.528 / 0.562 | 1.593 / 2.127 |
| 397,600 | 40,116,224 | 0.511 / 0.530 | 1.597 / 2.063 |
| 4,009,796 | 483,938,304 | 0.514 / 0.534 | 1.591 / 2.087 |

The [current query](../backend/src/traffic.ts) uses the time range of
the primary key, so only the latest 1,988 rows qualified at all three
sizes. An empty maintenance sweep took ~35 µs median. Advancing the
cutoff to remove two buckets took 4.64 ms and left 4,007,808 rows
(4,032 buckets). Page bytes include indexes and the rest of the schema.
These are memory timings. Cold disk pages, a long overdue sweep or
retaining several network versions can increase the cost. Keep disk
space for a WAL and online backups in addition to retained rows.

### Checkpoint experiment

Run `bun run capacity:replay --checkpoints`. This repeats the 2,000-device
replay with `PRAGMA wal_autocheckpoint=N` on
the **disposable** 1 KiB-page connection, in order 4000, 1000, 16000,
16000, 1000, 4000. Truncate the WAL before starting and checkpoint after
the last group. Include the final drain in `wchar`, exclude it from
group latency. All six final snapshot hashes were `b08838d4080c4e08`;
all six databases passed `quick_check`.

| N | WAL file bytes before drain | Total `wchar` | Batch p95 ms | Batch p99 ms | Slowest ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 1,115,104 | 40,015,656 | 11.07–11.23 | 11.49–13.20 | 21.37 |
| 4,000 | 4,248,624 | 37,261,384 | 1.13–1.34 | 12.04–13.28 | 14.17 |
| 16,000 | 16,819,384 | 35,730,336 | 0.94–0.98 | 1.69–1.89 | 17.84 |

With 4,000 pages the stalls recurred roughly every 60 groups. Raising
the threshold moved them about 240 groups apart. This changes their
percentile more than their duration. Keep the current roughly 4 MiB
checkpoint target. With `synchronous=NORMAL` spacing syncs further apart
can expose more acknowledged changes to loss on power failure. The same
file holds operator and account changes. Do not weaken sync or remove
per-device checks for a better benchmark. Existing databases keep their
page size. Long-lived readers can hold the WAL open beyond either target.

### Database decision

Keep **one SQLite file** with one owning process and separate tables for
the latest fix and section statistics. The assignment check, accepted fix
and aggregate belong together. A second telemetry file would require
coordinating reassignment, deletion, backup and restore across both files;
WAL does not provide crash atomicity across attached databases. It also
leaves the hot writes in the same queue. A replica can offload an expensive
report, but would duplicate a once-per-second read here and introduce lag
when a driver stops sharing. Never verify a token or assignment against a
lagging copy.

Revisit if real telemetry shows sustained writer backlog, operators waiting
on commits, growing WAL, lock errors, or a need for automatic failover.
First profile checkpoint time and disk queueing on the intended volume.
Move read-only historical analysis to an online backup if it holds the
writer back. A separate transactional service becomes worthwhile if
multiple hosts must accept writes concurrently. That change needs a plan
for sessions, revision invalidation, cursor ownership and recovery too.

## From a refresh to a link budget

To measure HTTP and TLS framing, place a transparent TCP byte counter on
loopback in front of the test Caddy instance. Relay the encrypted bytes
unchanged. Use one verified HTTPS/1.1 connection and one HTTP/2 session
in parallel, ask for Brotli and `Aayo-Full: columns-v1`, check `no-store`
and count one full GET followed by four incremental GETs at 5.05 s
intervals. Count server bytes
between issuing each request and reading the response body, then subtract
the compressed body length. Check that each connection stays open.

| GPS | HTTP/1.1 bytes over body | HTTP/2 bytes over body | HTTP/2 first request, over body |
| ---: | ---: | ---: | ---: |
| 300 | 681 | 151 | 2,624 |
| 2,000 | 726 | 214 | 2,785 |

These are short samples with the column format, a local certificate and
minimal request headers. HTTP/2 used about 75–87 incoming bytes per warm
request. Actual certificate chains, header compression, extra cookies and
protocol negotiation change these numbers. Use HTTP/2 at the edge. No
public HTTP/3 or cellular measurement was made.

Repeat the byte count with two disposable GPS credentials, one per
protocol, a ten-second reporting interval and a 21-byte JSON acceptance.
The first request / response including TLS used 2,010 / 2,505 bytes on
HTTP/1.1 and 1,959 / 2,508 on HTTP/2. Four subsequent reports reused
each connection. The HTTP/1.1 requests took 356–378 bytes and each reply
517 bytes; HTTP/2 took 259–263 and 116 respectively. At 2,000 devices
the warm HTTP/2 acknowledgements use about 0.19 Mbit/s before packets.
A fresh connection per report would raise that to about 4 Mbit/s here,
and adds handshakes to the CPU budget. Verify the radio's idle timeout.

**Planning model.** Use the mature Brotli means above, add the measured
response overhead, add 6% for packet overhead and budget only 70% of
sustained outbound capacity. Both percentages are assumptions. A link can
be shared with other services; reduce the budget accordingly. For visible
riders `R`, reporting devices `D`, and new guests per second `A`:

```text
live GET/s    = R / 5
GPS POST/s    = D / 10                    (D / 5 for fast phones)
warm bytes    = (mean body + response overhead) × 1.06
warm Mbit/s   = R × warm bytes × 8 / 5,000,000
link ceiling  = floor(0.70 × link Mbit/s × 5,000,000 / (8 × warm bytes))
```

| GPS | Protocol | Warm Mbit/s per 1,000 riders | 500 Mbit/s | 1 Gbit/s |
| ---: | --- | ---: | ---: | ---: |
| 300 | HTTP/2 | 5.67 | 61,749 | 123,499 |
| 300 | HTTP/1.1 | 6.57 | 53,297 | 106,595 |
| 2,000 | HTTP/2 | 29.42 | 11,897 | 23,795 |
| 2,000 | HTTP/1.1 | 30.29 | 11,556 | 23,113 |

These are **bandwidth ceilings only**, with no arrivals. Apply the lower
of this budget and the measured operating limit. The table uses rounded
mean bytes. In 60 mature frames the 300-device Brotli update had p95
3,246 and maximum 4,235 bytes. If all 120,000 readers received those
sizes in one cycle the corresponding rates would be 691 and 893 Mbit/s,
versus 680 at the mean. At 2,000 devices the p95 / maximum were 17,256 /
19,187 bytes, or 593 / 658 Mbit/s at 20,000 riders. Staggering spreads
the cost across frames. Mean traffic alone cannot predict queueing.

A commuter watching for an hour transfers about 2.55 or 13.24 MB for
warm updates at those fleet sizes, plus the first screen and map tiles.

### New guests and static assets

In the earlier direct gzip test with 1,000 riders / 300 GPS, `mixed` made
880 additional requests for 80 arrivals in 20 seconds: 43,176,560 bytes,
or 539,707 per guest. Total bodies rose to 22.46 Mbit/s. Repeat with
`https-mixed` on the compact-feed build, browser encodings and the same one
arrival per 50 polls. The number of active readers stays constant.

Each arrival starts with a complete live GET. In parallel, fetch 11 other
resources in sequence: HTML, catalogue, anonymous session, icon, two
scripts, stylesheet, two fonts, overview and the largest local street
tile. The last column includes all live and extra response bodies. The
asset time measures those 11 requests over shared connections, excluding
the time to run scripts or draw the screen.

| Riders | GPS | New guests/s | GET / POST p95 ms | Asset sequence p95 ms | Body Mbit/s |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 300 | 4 | 1.85 / 4.30 | 19.21 | 20.87 |
| 5,000 | 300 | 20 | 1.19 / 2.18 | 11.66 | 103.92 |
| 10,000 | 300 | 40 | 1.12 / 2.25 | 9.89 | 208.18 |
| 10,000 | 2,000 | 40 | 1.08 / 4.85 | 9.12 | 458.71 |

All 104,000 live reads, 5,800 uploads and 22,880 additional requests
passed. Of 494,225 extra bytes per arrival, **471,532 (95.4%)** had
immutable URLs. A cache hit on all of those files would leave 22,693
bytes on the origin, plus the live response. At 40 guests/s the difference
is 151 Mbit/s of origin traffic. A CDN can move that traffic off the VM;
the phone still has to download the files. Measure the actual cache hit
rate, arrival rate, map area and offline downloads separately.

For planning, let `U` and `F` be the mature Brotli update and compact
full sizes, `H` the HTTP/2 response overhead, and `P` the arriving
guest's extra page bytes at the origin. Assume another 5,000 bytes per
arrival for TLS setup and extra headers. This is an allowance, not a
measurement of a public handshake. Use ten-second GPS reports and the
measured warm 116-byte replies. For a mass replacement set `U = F`.

```text
arrivals/s A = R / 250              (one in 50 five-second polls)
origin B/s   = (R / 5 × (U + H) + A × (F − U + P + 5000) + D / 10 × 116) × 1.06
```

For example, at 15,000 readers and 300 devices the same-origin estimate
is 342 Mbit/s warm and **492 Mbit/s** during replacement. Serving all
immutable files elsewhere brings the origin to 102 and 252 Mbit/s.
At 10,000 and 300, even same-origin replacement takes ~328 Mbit/s, below
the 350 Mbit/s planning limit. New guests can set the limit before
steady polling does.

A cache helps most with the smaller fleet. To estimate its effect, use
`P = 494225 − 471532 × hit fraction`, where the fraction is measured in
**bytes** of immutable assets. Solve for riders at 70% of sustained
egress with the same guest mix. Each cell below gives the warm / full
bandwidth ceilings. A 90% hit fraction is a hypothetical cache result.

| Link | GPS | All files from origin | 90% of immutable bytes offloaded |
| --- | ---: | ---: | ---: |
| 500 Mbit/s | 300 | 15,345 / 10,670 | 41,609 / 19,016 |
| 500 Mbit/s | 2,000 | 7,385 / 3,607 | 10,610 / 4,236 |
| 1 Gbit/s | 300 | 30,692 / 21,341 | 83,223 / 38,035 |
| 1 Gbit/s | 2,000 | 14,775 / 7,217 | 21,226 / 8,476 |

Measure cache misses immediately after a release. Cold asset caches
and a server restart can coincide. Never cache a live response at the
edge to achieve these rates.

The [updated calculator](benchmarks/iterations.md#budget-for-a-restart)
uses the same formula and the latest guest page sample (494,623 bytes,
471,930 immutable). At 10,000 riders and 300 GPS devices it estimates
228.22 Mbit/s warm and 328.15 Mbit/s during a full refresh. To vary
arrivals, use `python3 tools/benchmarks/bandwidth.py 10000 300 500 --guests 2`.

### Allow for a full refresh

At 50,000 riders / 300 devices and 10,000 riders / 2,000 devices, the
original full JSON takes **1.07 or 1.11 Gbit/s** for a refresh for
everyone in five seconds. With compact full fleets those rates fall to
**793 or 800 Mbit/s** including the same warm header and packet allowances.
Evenly spreading the compact responses over a 500 Mbit/s link would
still leave 2.93 or 3.00 seconds' worth of bytes queued after five seconds:

```text
queue seconds = max(0, riders × full wire bytes × 8 / link bits per second − 5)
```

This simple queue model omits drops, timeouts, backoff, connection setup
and subsequent arrivals. A delayed reader may already have lost its
eight-second base and need another full response. If every rider must
recover within one poll while keeping 30% spare, budget for **full** reads:
about 22,000 / 4,370 web riders at 500 Mbit/s and 44,100 / 8,740 at
1 Gbit/s. With ordinary full JSON those budgets drop to about 16,300 /
3,150 and 32,500 / 6,300 respectively.
Check this case separately from a warm rate. Schedule planned restarts
off-peak, stagger returning clients and monitor the ratio of full to
incremental reads. Do not extend the lifetime of withdrawn positions to
hide a restart.

**Examples for a host acceptance test.** For a five-second recovery goal,
round down the full-read budget and also cap the initial target at the
connection count already exercised. Leave the extra room for other
requests. For example:

| Link | GPS | Target riders | Warm / full live GETs only | Warm / full with new guests |
| --- | ---: | ---: | ---: | ---: |
| 500 Mbit/s | 300 | 10,000 | 57 / 159 | 228 / 328 |
| 500 Mbit/s | 2,000 | 3,000 | 88 / 240 | 142 / 291 |
| 1 Gbit/s | 300 | 20,000 | 113 / 317 | 456 / 656 |
| 1 Gbit/s | 2,000 | 6,000 | 177 / 480 | 284 / 582 |

Rates are Mbit/s. The first pair assumes established HTTP/2 connections
and the compact format. The second includes GPS replies and the 2% arrival
mix with all assets on the origin. These are targets to approach in stages.
Confirm both fleet sizes, a burst of new handshakes, the actual guest mix
and a real roster update on the intended host.
At 500 Mbit/s with 300 devices and 10,000 readers, the recovery budget
allows about 45 new guests/s with this page sample. The model assumes
40. Allow less if a new visitor downloads more tiles or saves the area
offline. At the 500 Mbit/s, 2,000-device point, ordinary full JSON alone would
use 332 Mbit/s. Even four extra uncached guests/s could then consume
most of the remaining 18 Mbit/s of the recovery budget. Allow for
clients on older releases and offload immutable assets if arrivals
coincide with restarts.

The bandwidth bill also scales with **time at load**. Holding these four
warm live-only rates for 12 hours daily over 30 days means ~9.2, 14.3, 18.4 and
28.6 decimal TB respectively. These exclude guests and other responses.
Use tiered transfer prices and an hourly demand trace for a real quote.

### Saving the map offline

An [offline download](offline.md) is an explicit rider action. It includes
walking paths, local streets and both languages. Each update replaces
the whole package. Allow for these downloads in addition to normal page
visits. The phone's space estimate uses decoded bytes.

For the 42-route pilot, use the [same HTTP/2 byte counter](#from-a-refresh-to-a-link-budget)
on a fresh verified connection per encoding. Repeat the
[download sequence](../frontend/src/offline/storage.ts): `GET /offline.json`
twice (estimate and confirmation), then its 167 files and `/api/network`
with four concurrent readers, then `/offline-worker.js`. Omit credentials
and use `X-Aayo-Download: 1` on all except the worker script. Check
all sizes and SHA-256 hashes against the manifest and the catalogue
against the one already loaded. Both 171-request runs produced **8,208,867
bytes** to save, including 137,490 catalogue bytes. The **practice**
catalogue is larger. The figures below exclude the initial visit.

| Encoding | Response bodies | Of which immutable | Of which walking tiles | Downstream including HTTP/2 and TLS |
| --- | ---: | ---: | ---: | ---: |
| Brotli preferred | 2,736,961 | 2,698,904 | 1,642,725 | 2,768,825 |
| gzip | 2,831,174 | 2,784,979 | 1,667,204 | 2,863,463 |

One complete save per second adds **23.48 Mbit/s** with Brotli or
**24.28 Mbit/s** with gzip after the 6% packet allowance. At 10,000
riders / 300 devices, the 500 Mbit/s recovery example has only 22 Mbit/s
left inside the 70% budget. One save per second takes it to ~351.5 Mbit/s.
Allowing that rate lowers the calculated rider ceiling from 10,670 to
9,954; two saves per second lower it to 9,238. Reduce the trial target
or offload immutable files. They account for 98.6% of the Brotli bodies.
Verify the cache policy for explicit download requests, including after
a release. Preserve the file hashes and the previous complete package
until the new one is verified.

### Fleet edits during guest arrivals

Run `bun run capacity 10 300 https-recovery`, then change the two counts
in the order below. At 10,000 / 300 the [earlier guest trial](#new-guests-and-static-assets)
used 82% of one core across the group and 14 timed jobs at peak. This
left room to test up to 80 new guests/s in the recovery profile with
the same CPU, memory, lateness and queue limits.

After warmup, rename `load-0` through the disposable server's operator
API with the original route, session and revision. Measure four five-second
cycles of independent requests through Caddy with shared connections.
Keep uploading GPS. New guests replace established readers throughout.
Require the new name on the first cycle and successful incremental
updates for every returning reader afterwards. Count the live and
extra page bodies for each cycle. Divide `recovery.bytes × 8` by
5,000,000 for the first rate; use the remaining bodies over 15 seconds
for the second. POST p95 covers all four cycles.

| Riders | GPS | Guests in first cycle | Replacement GET p95 ms | POST p95 ms | First / later body Mbit/s | Group CPU % |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 300 | 1 | 6.84 | 6.12 | 0.92 / 0.05 | 5 |
| 100 | 300 | 2 | 3.51 | 4.62 | 2.84 / 2.09 | 8 |
| 1,000 | 300 | 20 | 1.76 | 4.28 | 28.40 / 20.85 | 31 |
| 10,000 | 300 | 200 | 1.04 | 2.90 | 282.56 / 208.27 | 84 |
| 15,000 | 300 | 300 | 0.94 | 2.40 | 421.20 / 312.40 | 96 |
| 20,000 | 300 | 400 | 0.86 | 2.60 | 563.92 / 415.72 | 108 |
| 1,000 | 2,000 | 20 | 1.79 | 10.89 | 88.94 / 46.16 | 40 |
| 3,000 | 2,000 | 60 | 1.37 | 10.26 | 267.56 / 138.76 | 56 |
| 6,000 | 2,000 | 120 | 1.22 | 7.35 | 535.16 / 278.34 | 73 |

All **224,440 timed live reads, 15,600 uploads and 49,379 extra
requests** passed with no misses, throttling or audit differences.
The first cycles included 56,110 full reads. The remaining three cycles
had 164,964 updates and 3,366 full reads for new guests. Peak group
memory was 139 MiB and the oldest observed fix was 11.01 s old.
At ten readers, 29 of 40 live reads were the first completed request
for that response. Their p95 was 6.84 ms, versus 3.03 ms for the other
11. At 1,000, only 46 of 4,000 were first, at 4.93 ms p95 versus 1.77 ms
for repeats. In the ten-reader run, the guest rotation picked just one
new guest across all four cycles, in the first one.

The 20,000 / 300 trial delivered 352.45 MB in the first cycle, including
197.69 MB for 400 guests' extra page resources. At 6,000 / 2,000 the
corresponding totals were 334.47 MB and 59.31 MB. These are short runs
with new traffic histories and no WAN shaping. Use the **larger mature
estimates with framing** above when choosing a link. At 15,000 / 300
the measured bodies alone already exceed the 350 Mbit/s planning limit
during a refresh, even though all local requests completed quickly.

### Limiting outbound traffic

Repeat the rename and guest mix with `bun run capacity 10 300 https-recovery 500`.
The optional [loopback relay](../tools/benchmarks/link.ts) sits between
the generator and Caddy. It forwards encrypted requests immediately.
All responses share one clock: for each chunk reserve
`bytes × 8 × 1.06 / (1000 × link Mbit/s)` milliseconds, allowing at most
one millisecond of credit after an idle period. The relay uses stream
backpressure. The operating system's network configuration stays unchanged.

`link.bytes` and `link.connections` include the initial reports and warmup.
`link.firstMbps` measures the encrypted server bytes released in the
first five seconds after the edit, including GPS replies and the packet
allowance. It is `null` if the run stops before five seconds.
`link.timedMbps` covers the actual measured time, normally four cycles.
For the later rate use
`(timedBytes − firstBytes) × 0.00848 / (elapsedMs − 5000)`. These windows
can cut across a guest's page download. `maxWaitMs` is the maximum
scheduled wait for one chunk; it excludes time buffered upstream.
The relay runs inside the generator and adds CPU and timer delay.
It models a shared egress constraint only. Mobile round-trip time,
packet loss, radio sleep, real TLS session churn and disk stalls still
need independent tests.

**Calibration.** Keep 16 concurrent HTTPS readers busy fetching the same
Brotli `/assets/valley-*.json` through the relay. Warm each once, then
fetch it 64 times per reader, checking status, coding and length. Divide
the increase in `link.bytes` times 8.48 by elapsed seconds and a million.
Each repetition returned 1,024 × 97,371 body bytes and 100,512,768 TLS
bytes. Two runs gave **499.90 / 499.86** and **999.72 / 1,000.21 Mbit/s**
at the two settings. The first uncapped 16-reader control finished in
52 ms and tripped the 325% CPU stop. A single uncapped reader still
delivered 4.32 Gbit/s of bodies. Keep the CPU guard and use the single
reader for that control.

**Edit with all files on the origin.** Run `https-recovery` in table order.
Use the last argument for the limit. Each p95 is in ms. GET covers the
first cycle, POST and the 11 extra requests per guest cover the whole
trial. Rates include the packet allowance. The short histories and the
generator's shared HTTPS connections differ from the mature HTTP/2
planning model.

| Limit Mbit/s | Riders | GPS | Replacement GET p95 | POST p95 | Guest assets p95 | First / later Mbit/s |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 500 | 10 | 300 | 6.21 | 5.59 | 20.77 | 1.13 / 0.20 |
| 500 | 100 | 300 | 3.75 | 5.77 | 27.85 | 3.28 / 2.48 |
| 500 | 1,000 | 300 | 2.14 | 4.27 | 23.28 | 31.58 / 23.55 |
| 500 | 10,000 | 300 | 2.24 | 2.54 | 14.58 | 314.12 / 234.74 |
| 500 | 1,000 | 2,000 | 2.41 | 11.14 | 25.50 | 96.84 / 51.22 |
| 500 | 3,000 | 2,000 | 3.27 | 8.99 | 23.02 | 289.08 / 152.45 |
| 1,000 | 10,000 | 300 | 1.27 | 2.67 | 10.24 | 315.00 / 234.98 |
| 1,000 | 15,000 | 300 | 1.33 | 2.55 | 9.51 | 471.50 / 353.16 |
| 1,000 | 20,000 | 300 | 1.53 | 2.50 | 8.85 | 630.07 / 468.89 |
| 1,000 | 3,000 | 2,000 | 1.46 | 10.90 | 14.32 | 288.55 / 152.63 |
| 1,000 | 6,000 | 2,000 | 1.74 | 8.77 | 12.74 | 576.66 / 304.51 |
| 500 | 15,000 | 300 | 3.26 | 2.39 | 17.04 | 471.85 / 352.17 |

All twelve rows completed **336,440 live reads, 20,800 uploads and
74,019 other requests**. They included 84,110 full replacements,
247,284 incremental reads and 5,046 later full reads. No misses,
throttling or database discrepancies. The peak was 139 MiB, the
oldest observed fix was 11.011 s old and the maximum timed queue
was 57 of 512 jobs. These tests used up to 57 relay connections.

**Release recheck.** After adding the optional GPS listener and updating
the offline catalogue check, the 11 extra resources grew by 123 compressed
bytes per guest to 494,348. Repeat at 500 Mbit/s without offload: 10, 100,
1,000 and 10,000 riders with 300 GPS, then 3,000 with 2,000 GPS. All
56,440 reads and 6,400 uploads completed without misses or throttling.
The last two replacement cycles used **314.23 and 289.26 Mbit/s**.
GET / POST p95 was 2.28 / 2.57 ms and 3.19 / 9.57 ms respectively, with
the same timing windows as above. These runs used ordinary HTTPS tokens.
The sizing examples use the earlier asset sample; the change adds less
than 0.1 Mbit/s even at 80 new guests per second.

At 15,000 / 300 the 500 Mbit/s cap raised guest p95 from 8.57 ms
without a cap to 17.04 ms and peak pending jobs from 16 to 22.
The replacement used **94%** of the link and even the later cycles
exceeded the 350 Mbit/s planning budget. Keep the lower host target.

**Stop at 20,000 / 300 on 500 Mbit/s.** All 20,000 initial reads
completed. After the edit the relay delivered **499.68 Mbit/s** over
2.35 s before the test ended, including drain. The queue filled and
the generator missed 21 slots. Only 7,441 replacements, 150 guest
sequences and 60 uploads completed. Their p95 times were 109, 1,016
and 106 ms. All 60 accepted uploads matched SQLite. Dispatch p95
was 1.74 ms and group CPU 138% with no throttling. At 1 Gbit/s the
same workload passed, using 630 Mbit/s during recovery. Increasing
the pending limit would hide a growing queue. Address outbound traffic
first.

Repeat the 500 Mbit/s cases with a fresh database. At 10,000 / 300
the first five seconds used 314.21 Mbit/s, within 0.1 Mbit/s of the
earlier result. At 20,000 / 300 the queue filled again at 499.79 Mbit/s
with 21 misses in a 2.38 s run. All 60 accepted uploads matched the
database. The original driver divided even a partial cycle's bytes by
five seconds. The repeat explicitly checked `firstMbps: null` on this
early stop. Use `timedMbps` to inspect the load up to shutdown.

### Serving immutable assets elsewhere

Start with `bun run capacity 10 300 https-offload 500`. Keep the same
deployment proxy, guest schedule, edit, GPS posts and five-second
refreshes. Model the requests reaching the origin with a warm static
cache. The first guest in each group of ten fetches the complete page
sample and checks that the seven files under `/assets/` are public and
immutable. For the other nine, count those files in
`arrivals.offloadedReads` and omit them from the origin traffic.
Every guest still requests the HTML, icon, session, catalogue and full
live feed. Keep `no-store` responses out of shared caches.

With this fixed page sample, each complete group saves **4,243,788
origin body bytes**. An incomplete group can have a lower hit rate.
The phone still downloads the assets. This experiment measures local
origin load at a specified hit rate. CDN performance, cache fills after
a release and time to paint require separate measurements.

| Riders | GPS | Replacement GET p95 ms | POST p95 ms | Peak timed jobs | First / later Mbit/s |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 300 | 4.24 | 4.27 | 8 | 1.13 / 0.19 |
| 100 | 300 | 2.47 | 4.02 | 8 | 2.46 / 0.86 |
| 1,000 | 300 | 1.88 | 3.72 | 8 | 17.10 / 9.18 |
| 10,000 | 300 | 1.37 | 2.97 | 16 | 168.88 / 89.52 |
| 15,000 | 300 | 1.29 | 2.09 | 16 | 254.44 / 135.55 |
| 18,000 | 300 | 1.42 | 3.55 | 110 | 303.65 / 160.30 |
| 20,000 | 300 | 2.08 | 2.41 | 25 | 339.34 / 178.29 |
| 1,000 | 2,000 | 2.09 | 11.02 | 44 | 82.25 / 36.45 |
| 3,000 | 2,000 | 2.20 | 12.37 | 48 | 243.54 / 108.86 |
| 4,000 | 2,000 | 2.88 | 10.69 | 46 | 326.72 / 145.30 |

All ten runs on the simulated 500 Mbit/s link passed. The origin served
288,440 live reads, 16,200 uploads and 27,122 other requests. For 5,769
guests the model omitted 36,337 static requests worth 2.45 GB of bodies.
There were no missed slots, throttled periods or database differences.
Peak group memory was 139 MiB. At 20,000 / 300 the trial that previously
filled the queue completed all four cycles, peaking at 25 timed jobs.
The first 400 guests saved 169.75 MB of origin bodies, and every rider
still received the renamed vehicle.

The 110 pending jobs at 18,000 / 300 warranted a repeat. The slowest
read in the first run took 31.74 ms in a later cycle. The slowest
replacement took 5.48 ms. On repeat the queue peaked at 23 and the
slowest read took 5.66 ms. The cause of the brief delay is unresolved.
The link rates were repeatable: **303.65 / 303.70 Mbit/s** in the
first cycle. At 4,000 / 2,000 the same comparison gave **326.72 /
326.10 Mbit/s**, with 46 / 53 jobs at peak. Both repeats passed.

**Targets if the cache is effective.** With 90% immutable byte hits,
the [mature HTTP/2 estimate](#new-guests-and-static-assets) at 20,000 /
300 is **368 Mbit/s** during replacement, over the 350 Mbit/s budget
despite the short run passing. Keeping 30% spare there would require
at least 95.7% hits. Test **18,000 / 300** or **4,000 / 2,000** first,
at projected rates of 331 and 330 Mbit/s. These leave little room for
offline downloads. Use the lower, [uncached targets](#allow-for-a-full-refresh)
while the hit fraction is unknown or a release can empty the cache.

## Hosting assumptions

A concrete comparison is one Linux x86-64 **c7i.xlarge**, nginx for rider
HTTPS and hardware mTLS, a single Bun AOT process and an encrypted
gp3 volume for SQLite.
[AWS lists](https://docs.aws.amazon.com/ec2/latest/instancetypes/co.html)
four vCPUs, 8 GiB and network baseline/burst of 1.562/12.5 Gbit/s. vCPUs
on that instance share two physical cores. Verify the region and instance
type with `aws ec2 describe-instance-types` before sizing. Test at
500 Mbit/s and 1 Gbit/s of usable sustained egress; [AWS network credits
and packet limits](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-network-bandwidth.html)
make short burst rates a poor capacity target. [gp3](https://docs.aws.amazon.com/ebs/latest/userguide/general-purpose.html)
starts at 3,000 IOPS and 125 MiB/s. Recheck sync latency, IOPS and queue
length on EBS. A local NVMe write count cannot predict its tail latency.

Keep the [deployment protections](deployment.md), including a private
upstream, HTTPS, filtered access logs and online backups. At high arrival
rates put content-hashed assets behind a CDN or
[Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/).
Route `/assets/` on the existing HTTPS hostname. The [offline downloader](../frontend/src/offline/storage.ts)
requires same-origin responses, rejects redirects and checks decoded
bytes. Keep previous hashes during rollout and disable automatic content
rewrites. Revalidate the HTML, worker script, offline manifest and
catalogue, forward cursor headers and respect `no-store` on live, operator
and account requests. Do not serve a cached position after withdrawal.

A Worker cannot directly run this native Bun executable against
its local WAL file. Moving to [D1](https://developers.cloudflare.com/d1/platform/limits/)
would involve rewriting the transaction and temporary session design; a
single D1 database also processes queries serially. No AWS or Cloudflare
resources were provisioned.

### Checks on the intended host

1. Use synthetic credentials, an isolated catalogue and the intended
   storage and logging configuration. Put the generators on other machines.
   Verify quotas, descriptor limits, CPU credits if applicable, and actual
   sustained throughput in both directions before interpreting latency.
2. Repeat 10, 100 and 1,000 riders first. Raise one population at a time.
   Record offered and completed requests, queue delay, response percentiles,
   timeouts, open sockets, handshakes, bytes and the age of positions
   received on a representative phone. Require all expected uploads and
   audit the final fixes. Compare unsynchronized units with bursts.
3. At a candidate load, run through the busiest hour. Record CPU by
   process, throttling, RSS, WAL size and volume queueing. Include the
   expected cold guest fraction, offline saves and cache misses. Measure
   completion of a real journey search while the map is updating.
4. Repeat the edit and reconnect tests. Confirm a withdrawal on the next
   successful refresh. Observe how long it takes the link queue and the
   fraction of full responses to settle. Check the operator dashboard and
   a restored backup. Reduce the target on misses, stale positions or
   growing queues even if most reads are fast.

### What the traffic can cost

Illustrative USD, December 2026. Assume 1,000 visible riders and 300
reporting devices for 12 h/day over 30 days, with the server up 720 h.
There are 259.2 million live reads and 38.88 million uploads. Hours at
peak matter more than the number of registered accounts.

- [Mumbai EC2 price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv)
  (24 December, shared Linux `c7i.xlarge`, `SMKC8Z3MF4HJNNCA`):
  $0.1785/h, or **$128.52**. The HTTP/2 model gives ~923 GB decimal
  (~860 GiB) for warm polls and GPS replies. Using binary billing units,
  [Mumbai transfer](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/current/ap-south-1/index.json)
  at $0.1093/GB for the first tier adds about **$83** if all of the
  [shared 100 GB allowance](https://aws.amazon.com/ec2/pricing/on-demand/)
  is available. This is a sizing estimate. Use the actual billed bytes,
  regional tiers and account discounts. Add the volume, backups, public
  address, monitoring, log retention and taxes.
- **Sensitivity to arrivals.** Replace 2% of polls with new guests for
  the same 360 busy hours. That is four arrivals/s or 5,184,000 visits.
  The [guest model](#new-guests-and-static-assets) now gives 3,699 GB
  decimal from the origin, about **$366** for transfer. Serving 90% of
  immutable bytes elsewhere brings that to 1,367 GB, about **$128**,
  before cache delivery costs. This example excludes offline saves,
  fleet edits and restarts. Measure guest turnover before pricing a VM.
- Sending just the live reads and uploads through
  [Workers Standard](https://developers.cloudflare.com/workers/platform/pricing/)
  would cost **$91.42** for subscription and requests:
  `$5 + (298.08 − 10) × $0.30`. Add CPU above the included 30 million
  CPU-ms, storage and any origin costs. Proxying every response from EC2
  still consumes origin bandwidth. Serving static files directly can avoid
  both origin traffic and dynamic Worker invocations.
- At the observed 2,516 section observations per 3,000 reports the same
  activity would change ~71.5 million rows before indexes and cleanup.
  [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
  includes 50 million writes on Paid, then $1/million. Index changes can
  count separately. Per-rider SQL would multiply reads; a port still needs
  a shared immutable frame and prompt invalidation. Price the complete
  alternative and test recovery before changing storage.
