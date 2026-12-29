# <img src="frontend/public/aayo.svg" width="36" alt=""> Aayo · आयो

<img src="frontend/public/valley-ride.svg" align="right" width="120" alt="A blue bus crossing Kathmandu Valley">

**Plan a trip across Greater Kathmandu in English or Nepali.** Find where
to board, compare direct rides and transfers, and follow a vehicle to
your stop. You can try the map without an account or location permission.

**[Open map](https://shreyam1008.github.io/aayo/app.html#/)** ·
**[नेपाली](https://shreyam1008.github.io/aayo/ne.html)** ·
**[Plan a trip](https://shreyam1008.github.io/aayo/app.html#/plan)**

> **The public preview is a simulation.** It runs in your browser on
> real OpenStreetMap streets. The [42 routes and 209 stop areas](docs/network.md),
> moving vehicles, times and example fares are for demonstration. Check
> actual service, boarding points and prices with a local operator.

[Run locally](#run-locally) · [How it works](#how-it-works) ·
[Performance](#performance) · [Documentation](docs/README.md) ·
[License](#license)

## Try a trip

1. Open [Babar Mahal → New Baneshwor](https://shreyam1008.github.io/aayo/app.html#/plan?from=babar-mahal&to=new-baneshwor&direct=true).
   Compare the five lines. On **B12**, open **Where to board** and look
   for the **Banepa Tindobato** sign. The next stop is **Buddhanagar**.
2. Tap a row marked **Departs** to follow that vehicle. The card shows
   where to get off and how many stops remain. Choose **Back → Swap stops**
   for the return trip. On B12, look for the **Ratna Park** sign.
3. Try a transfer: [Sankhu → Aakashdhara](https://shreyam1008.github.io/aayo/app.html#/plan?from=sankhu&to=aakashdhara).
   Tap **Chabahil** to see the change from B8 to M6.

Search accepts `New Baneshwor`, `Naya Baneshwar` and `नयाँ बानेश्वर`.
To try the app offline, open a trip and choose **Save trip on device**,
then **Saved → Offline map → Download routes and map**. Wait for **Ready
offline**. Reopen **Saved** in the same browser to use the route map,
walking paths and fare guide. Vehicle updates require a connection.

[Rider walkthrough](docs/walkthrough.md) · [नेपालीमा यात्रा योजना](docs/windows.md#rider-guide-in-nepali) ·
[Offline guide](docs/offline.md) · [Fares and discounts](docs/fares.md)

## Run locally

The full app adds rider accounts, an operator dashboard, GPS pairing,
route corrections and private suggestions. For a local evaluation, install
[Bun 1.5.0](https://bun.com/docs/installation) and [Node.js 24 LTS](https://nodejs.org/).
The map data and SQLite engine are included. You need no map key, database
server or GPS hardware.

```sh
git clone https://github.com/shreeyam-01/GPS_with_database.git
cd GPS_with_database
bun install --frozen-lockfile
bun run demo
```

Open **[127.0.0.1:3000](http://127.0.0.1:3000/)** and select **Watch a bus**
at Ratna Park. Open [Operator](http://127.0.0.1:3000/admin) → **Try demo
operator** to inspect a route or [pair a test sender](docs/walkthrough.md#try-the-fleet).
Keep the demo on this computer: anyone who reaches it can use that shortcut
by default. Stop it with `Ctrl+C`.

- **Editable practice fleet:** Run `bun run local` instead. Open the
  [map](http://127.0.0.1:31846/) and [dashboard](http://127.0.0.1:31846/admin)
  in separate tabs. Sign in as `admin` with the generated password in
  `data/practice/operator-password`. [Practice](docs/simulation.md#shared-local-service)
  keeps your edits and runs a separate GPS worker.
- **Windows x64 without the toolchain:** [Download the unsigned demo](docs/windows.md#watch-a-bus)
  from a successful GitHub Actions run. Extract it and open `Aayo-Demo.exe`.
  Its temporary fleet resets when you close the console.

## How it works

The [browser preview](docs/service.md#public-web-preview) simulates the fleet
in a worker. On a full [server](docs/architecture.md), a GPS reading takes
this path:

1. A [paired phone](docs/tracker.md) sends a position over HTTPS. Managed
   trackers can use [HTTPS JSON or gRPC](docs/devices.md) with a client
   certificate and a device token.
2. The Bun and Hono server checks the assignment and reading, matches the
   vehicle to its route and writes to SQLite before acknowledging the fix.
3. A visible map checks for changes every five seconds. The React app
   calculates departures, transfers and walking directions locally. It
   pauses estimates for off-route vehicles or readings older than 45 seconds.

**Privacy:** Search text and precise rider pins stay in the browser.
Map file requests can reveal the area in view. Anyone using the same browser
profile can see trips saved on that device. **Reported vehicle positions
are public.** Use synthetic data for testing. See [accounts and privacy](docs/accounts.md)
and [what the crew should know](docs/devices.md#show-the-crew-first).

## Performance

At 2,000 simulated vehicles, sending only changes cut median request time
from **367 to 179 ms** in [throttled Chromium](docs/capacity.md#refreshing-a-visible-map).
We also varied rider and GPS demand independently. These are separate
local trials with a shared limit of **four CPU equivalents and 8 GiB**,
including the server, database, proxies and test clients.

| Rider feeds | GPS devices | Completed each second | Test duration |
| ---: | ---: | --- | --- |
| [170,000](docs/benchmarks/nginx.md#sustained-rider-rates) | 300 | 34,000 reads and 30 GPS reports | 60 s × 4 |
| [40,000](docs/benchmarks/nginx.md#with-2000-moving-trackers) | 2,000 | 8,000 reads and 200 GPS reports | 60 s × 2 |
| 1,000 | 10,000 | 200 reads and 1,000 streaming GPS reports | 20 s |
| 1,000 | 50,000 | 200 reads and 5,000 GPS reports over local HTTP | 20 s |

Both minute tests used **64 shared rider connections** through one nginx
service. The first fleet downloads alone needed about 1.95 and 2.76 Gbit/s
respectively. With the same load generator and Caddy on GPS, two more
minutes passed at 34,000 reads/s. In [separate tests](docs/benchmarks/nginx.md#individual-connections),
10,000 riders and 300 trackers each had their own TLS connection.

**[29 December repeat](docs/performance.md#bun-toolchain-recheck):** With
2,000 trackers the release missed six of 480,000 reads in one minute,
then completed two full minutes at 8,000 reads/s. At 34,000 reads/s
both comparison builds filled the test client’s queue and missed reads.
Use the bandwidth estimates below when sizing a host.

**Why bandwidth matters:** On a simulated 500 Mbit/s link, a fleet edit
with 15,000 riders and 300 trackers used 456 Mbit/s in the first five
seconds. [Caching seven static files](docs/benchmarks/iterations.md#an-empty-nginx-cache)
outside that link cut the rate to 214 Mbit/s. Sending just the name
change brought it to 102 Mbit/s. Real cache hit rates still need measuring.

**[Performance report](docs/performance.md)** · [28 charts](docs/benchmarks/README.md) ·
[One nginx service](docs/benchmarks/nginx.md) ·
[49 repeats](docs/benchmarks/bun-tools.csv) · [49 proxy trials](docs/benchmarks/single-proxy.csv) · [115 earlier trials](docs/benchmarks/trials.csv) ·
[500 Mbit/s and 1 Gbit/s estimates](docs/performance.md#bandwidth-and-recovery)

## Code and checks

| Directory | What lives here |
| --- | --- |
| [frontend/src](frontend/src) | React map, rider planner, offline downloads, operator dashboard and phone sender |
| [backend/src](backend/src) | HTTP API, GPS ingestion, accounts, SQLite and simulation |
| [packages/transit](packages/transit/src) | Shared TypeScript types, geometry, departures, transfers and feed format |
| [tools](tools) · [benchmarks](tools/benchmarks) · [e2e](e2e) | Data checks, recovery drills, performance tests and Playwright journeys |
| [deploy](deploy) · [docs](docs/README.md) | Service configuration, setup guides, design decisions and measurements |

`bun run check` runs Bun’s type checker, linter and formatter. Use
`bun run test:unit` for the quick tests. On Linux, `bun run verify` also
checks AOT compilation, validates the maps and charts, builds both sites
and the GPS worker, and rehearses a backup and restore. These checks use
Bun 1.5.0 and Node.js 24. Python is only needed to [regenerate the map
and routes](docs/geography.md#rebuild) or test a [separate gRPC client](docs/deployment.md#enable-grpc-for-trackers).
See the [release checklist](docs/verification.md#run-the-release-checks) for
browser and Windows tests and the [code guide](docs/README.md#find-the-code)
for entry points.

[![Verify Aayo](https://github.com/shreeyam-01/GPS_with_database/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/shreeyam-01/GPS_with_database/actions/workflows/verify.yml)

## License

The [Aayo Evaluation License](LICENSE) lets you read the source and try
the unchanged application locally for private evaluation. **Get written
permission first** to modify, reuse, redistribute, host or commercialize it.
[Request permission](https://github.com/shreeyam-01/GPS_with_database/issues/new?title=Permission%20request%3A%20)
with a short description of the intended use. Issues are public; leave out
private details.

[Map](docs/geography.md) and [route data](docs/network.md#sources-and-rights)
© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Third-party software and fonts retain their own terms. See the
[notices included in the app](https://shreyam1008.github.io/aayo/licenses.txt).
