# What limits a live bus map?

[Performance report](../performance.md) · [Chart index](#chart-index) ·
[One-proxy data](single-proxy.csv) · [Earlier trials](trials.csv) · [Reproduction guide](../performance.md#repeat-the-measurements)

[29 December recheck](../performance.md#bun-toolchain-recheck) · [49 additional runs](bun-tools.csv).
The tables and charts below preserve the 26–27 December results.

**How could Aayo serve 170,000 rider feeds for a minute yet fail at 20,000?**
The first test sent small updates over shared local connections. In the
second, a fleet edit forced a full refresh while new guests downloaded
the map, all through a simulated 500 Mbit/s link.

The [nginx experiment](iterations.md#an-empty-nginx-cache) repeated the
20,000-rider test with a separate cache for seven public files. With a
fresh cache, the full refresh took 284 Mbit/s in the first five seconds.
Bypassing that cache filled the link after 3.68 seconds. All guests
requested the same files, so real cache hits need measuring separately.

![At 15,000 riders, caching public files reduced first-cycle origin traffic from 456 to 214 Mbit/s. Sending the name update as well brought it to 102 Mbit/s.](edge.svg)

## Chart index

The middle column opens each of the 28 figures. The last column links
to the test conditions, interpretation and results behind them.

| Question | Charts | Method and results |
| --- | --- | --- |
| How do the first 10, 100 and 1,000 users and devices compare? | [Grow both](joint.svg) · [Add riders](riders.svg) · [Add GPS devices](gps.svg) | [Initial trials](iterations.md#start-small) · [Cold starts](#add-riders) · [Large fleets](#add-trackers) |
| How much work does typing take? | [Vehicle ranking](search.svg) · [Browser keystrokes](typing.svg) | [English and Nepali queries](iterations.md#rider-search) |
| What reaches the phone? | [Full fleet and updates](feed.svg) · [Refresh time](phone.svg) · [Brotli](compression.svg) | [Same movements, different bytes](#send-only-what-changed) · [Background work](iterations.md#shared-compression) |
| Where do CPU and RAM go? | [Processes](resources.svg) · [Proxy CPU](proxy.svg) · [Three TLS endpoints](tls.svg) · [Separate sockets](sockets.svg) | [Resource accounting](#count-both-ends) · [Rider HTTPS](iterations.md#rider-https) |
| Can one proxy serve riders and GPS? | [One nginx service](single-proxy.svg) | [Matched GPS trials](nginx.md) · [Measurements](single-proxy.csv) |
| Which rates held up? | [Queue and missed work](pressure.svg) · [Connection reuse](reuse.svg) · [One-minute repeats](minutes.svg) | [34,000 reads/s](nginx.md#sustained-rider-rates) · [Failures and controls](iterations.md#the-generator-queue) |
| How should trackers connect? | [Persistent TLS](connections.svg) · [JSON and gRPC](trackers.svg) · [Reconnections](reconnect.svg) · [Open streams](streams.svg) | [Tracker choices](#keep-the-connection-open) · [Moving devices](iterations.md#the-gps-writer-and-the-map) |
| Can one writer keep up? | [Frame assembly](refresh.svg) · [Read and write latency](ingest.svg) | [Committed rows and full-query checks](iterations.md#the-gps-writer-and-the-map) |
| What happens after a fleet edit? | [Full refresh](recovery.svg) · [Rename](rename.svg) · [Modeled cache](cache.svg) | [Link saturation](#plan-for-a-fleet-edit) · [Four matched cases](iterations.md#what-buys-the-most-headroom) |
| What can a cache save? | [Empty nginx cache](edge.svg) · [Slow hits](wait.svg) · [Restart budget](budget.svg) | [Measured cache fills](iterations.md#an-empty-nginx-cache) · [Bandwidth calculator](iterations.md#budget-for-a-restart) |

Of the [115 timed trials in the second round](iterations.md#how-to-read-the-evidence),
106 passed. **Nine filled the client queue** even though no HTTP requests
failed. The [20-second tests](pressure.svg) show the load at each step;
the [minute tests](minutes.svg) show which results held up on repeat.
The [next 49 timed trials](nginx.md#measurements) added 46 passes and
three more runs with missed work. Across the two tables, 152 of 164
trials passed, delivering 57,615,080 timed reads and 721,460 GPS receipts.

**26–27 December 2026 · [Local trials](../capacity.md#reproduce-the-experiment).**
Each rider polls every five seconds. Each tracker reports every ten.
The charted load tests used synthetic traffic on Linux. Four CPU
equivalents and 8 GiB covered both server and generator. GET/s and
POST/s show completed requests per scheduled second. A p95 of 2 ms
means 95% finished within 2 ms. [Socket counts](../capacity.md#individual-connections-for-both-riders-and-trackers)
come from separate tests.

## Send only what changed

In an [earlier trial](../performance.md#rider-demand-and-fleet-size)
on 1.5 cores and 2 GiB, sending changes cut body traffic from 17.39 to
6.88 Mbit/s for 1,000 riders and 300 trackers. The [replay](../capacity.md#lossless-feed-experiments)
isolated the format by giving each encoder the same movements.

![Mean gzip bytes per response fell from 14,023 to 3,244 for 300 devices and from 79,807 to 17,585 for 2,000.](feed.svg)

Grouping movement fields into columns and sending only changed road
sections saved [another 36%](../capacity.md#compression-and-traffic-detail)
over the first update format. New riders get a
[compact full fleet](../capacity.md#a-smaller-full-fleet).

On a [throttled Chromium phone profile](../capacity.md#refreshing-a-visible-map),
the next GET for 2,000 moving vehicles took 188 ms less. At 250 kB/s,
the 47.8 kB smaller body accounts for about 191 ms. The map still has
every vehicle available for searches and transfers.

![At 300 vehicles, median update time fell from 149 to 119 ms. At 2,000 it fell from 367 to 179 ms. Both repeat runs matched those times.](phone.svg)

## Add riders

Hold 300 moving trackers at 30 reports/s. Give each rider one full read
in the first five seconds, then four updates. The rightmost bars show
outstanding jobs in the **test client**. Both failures came before steady
polling: the client missed slots with zero HTTP errors.

![From 10 to 80,000 riders, all scheduled reads completed. Cold starts at 100,000 and 120,000 filled 512 slots. Preparing the pool let both pass.](riders.svg)

Preparing the pool with health requests let the [streaming gateway trial](../capacity.md#riders-and-a-streaming-gps-gateway)
reach **24,000 GET/s**. A minute repeat verified 1,440,000 updates and
1,800 GPS receipts. [Grouped JSON uploads](../capacity.md#a-minute-of-uninterrupted-updates)
also passed at this rate. Both needed about 1.5 Gbit/s for startup bodies.
A [140,000-rider JSON repeat](../capacity.md#retesting-the-initial-wave)
completed every request but hit CPU throttling twice at startup.

## Add trackers

Hold 1,000 riders at 200 GET/s. At 10,000 trackers, [staggering uploads](../capacity.md#increasing-gps-independently)
instead of sending 200 together cut upload p95 from 21.53 to 0.78 ms.
Server CPU rose from 13.60% to 16.85% of one core. The next comparison
kept uploads staggered and changed the first response.

![At 40,000 trackers, peak startup jobs fell from 393 to 261. At 50,000, the original full response missed 21 slots; compact responses peaked at 502 of 512.](gps.svg)

At 40,000 devices, initial read p95 fell
[from 76.22 to 43.37 ms](../capacity.md#retest-with-compact-full-fleets).
At 50,000 the compact run verified **100,000 uploads in 20 seconds**,
but each phone would still need 1.09 MB for its first fleet.

## Count both ends

Compare processes **within** each [minute run](../capacity.md#riders-and-a-streaming-gps-gateway):
the populations and startup procedure both changed. The generator simulated
riders and vehicles. RSS is resident memory at the end of the minute.

![With 120,000 riders, Caddy averaged 1.78 cores and the generator ended at 173 MiB RSS. With 2,000 GPS streams, Caddy ended at 363 MiB and the generator at 148 MiB.](resources.svg)

### Comparing proxy paths

At a fixed 80,000 riders and 300 trackers, [server CPU](../capacity.md#isolating-the-proxy)
averaged 19.15% of one core over direct HTTP, 21.75% with Bun TLS and
151.33% through Caddy. The proxy also forwarded and logged requests.
The temporary TLS listener lacked automatic certificate renewal.

The comparison kept Caddy on the private GPS site, changed only the rider
site and used a prepared connection pool. The [next round](iterations.md#rider-https)
found enough spare CPU to test higher rates, then hit a limit in the client.
The [three-way comparison](iterations.md#what-if-bun-terminates-tls)
measured direct Bun TLS too. nginx kept the public HTTP/2 listener
and took 0.29 more serving cores than the direct control at 24,000 GET/s.

![At 24,000 reads/s, the two proxy roles together used 31% of one core with nginx for riders and 176% with Caddy for both sites.](proxy.svg)

Limiting the load generator to [64 active HTTP requests](iterations.md#did-tls-connections-get-reused)
eliminated extra handshakes in three 20-second runs. Two minutes in
separate processes passed at **32,000 reads/s**. The highest short
pass delivered **40,000 reads/s** for 200,000 polling schedules but used
509 of 512 queue slots at peak. The first fleets would have needed
2.31 Gbit/s for the bodies alone.

In the [next comparison](nginx.md#change-the-gps-proxy), using one nginx
for both sites lowered peak group memory in the four gateway pairs shown.
With 10,000 streams it saved 349–407 MiB. The 99th percentile GPS report
took 8.48–8.50 ms, compared with 7.91–8.74 ms with a separate Caddy site.
With one nginx service and [shared timers in the load generator](nginx.md#sustained-rider-rates),
**34,000 reads/s** passed four times. With the same generator and Caddy
on GPS, both control minutes also passed. At 36,000 reads/s the second
nginx-only minute missed 12 reads. With [2,000 moving trackers](nginx.md#with-2000-moving-trackers),
two minutes passed at 8,000 reads/s, requiring 1.06 Gbit/s in updates.

## Keep the connection open

In the [GPS-only HTTPS test](../capacity.md#mutual-tls-and-connection-reuse),
reusing 2,000 connections halved Caddy CPU from 19.6% to 9.8% of one core.
Each POST still needed a valid device token.

![From 10 to 2,000 trackers, reusing connections reduced upload p95 at every size. At 2,000 it fell from 3.712 to 2.215 ms.](connections.svg)

With authentication, positions and socket count fixed, [the Go client](../capacity.md#flow-control-on-a-dedicated-tracker)
used **59% fewer bytes** for a tuned gRPC stream than for HTTP/2 JSON.
The fixed receive window saved 91 bytes per exchange over default
streaming. Smaller buffers then saved 31 MiB of client RAM. These tests
used Caddy. [With nginx for GPS](nginx.md#individual-connections) the same
client received 35 more bytes per fix on reused streams.

![With 2,000 connections, JSON used 345 bytes per exchange and 138 MiB client RSS. Tuned streaming used 142 bytes and 173 MiB; server CPU fell from 21.20% to 13.75% of one core.](trackers.svg)

In the [delayed-link test](../capacity.md#bun-and-go-gps-senders),
tuned Go and Bun streams both used 144 bytes on reuse with slightly longer
device IDs. Reopening for each reading cost about 4.7 kB for tuned streaming
and 5.0 kB for Go JSON. The Bun server stayed the same.

![With 40 ms added each way, reused p95 was about 86 ms. Fresh JSON connections took about 168 ms at p95 and fresh gRPC streams about 250 ms.](reconnect.svg)

## Plan for a fleet edit

At 20,000 riders, the [uncached run](../capacity.md#limiting-outbound-traffic)
delivered **499.68 Mbit/s over just 2.35 seconds**. The queue filled
with the group averaging 1.38 cores. A repeat stopped too. At 1 Gbit/s
the same workload passed. The chart measures encrypted traffic plus a
6% packet allowance. Only complete five-second intervals get bars.

![At 15,000 riders, modelling 90% cache hits on immutable bytes reduced origin traffic from 471.85 to 254.44 Mbit/s. At 20,000 the cache model passed at 339.34 Mbit/s.](recovery.svg)

The [cache model](../capacity.md#serving-immutable-assets-elsewhere)
omitted static requests; no CDN was deployed. With a longer traffic
history, 20,000 riders would need an estimated 368 Mbit/s, above the
350 Mbit/s budget. Until cache performance is known, approach the
[uncached targets](../capacity.md#allow-for-a-full-refresh) in stages:
10,000 riders with 300 GPS devices or 3,000 riders with 2,000 devices.

An [updated rider can receive a name change](iterations.md#when-a-vehicle-changes-its-name)
with the next position update. This saved 24.6–58.7% of first-cycle
traffic across six matched trials. A restart still needs the full fleet.

![First-cycle bandwidth before and after a rename, at both link limits and with a simulated cache.](rename.svg)

## Add a comparison

In [charts.ts](../../tools/benchmarks/charts.ts), copy a `compare()` call
for grouped bars, `ramp()` for a load series or `latency()` for paired
timings. Supply a unique filename stem, date, units and checked values.
Link the test conditions here and describe the result in the image’s
alt text. Regenerate the SVGs from the repository root:

```sh
bun tools/benchmarks/charts.ts
bun tools/benchmarks/charts.ts --check
```

The script runs with Bun alone. [Historical values](../../tools/benchmarks/history.ts)
use the same [SVG renderer](../../tools/benchmarks/figure.ts).
[trials.csv](trials.csv) holds the second round of load measurements,
[single-proxy.csv](single-proxy.csv) covers the GPS proxy comparison, and
[connections.csv](connections.csv) covers independent connections.
`--check` validates the counts, checks the later repeats separately and compares the generated SVGs with the
published files byte for byte, without changing them.
