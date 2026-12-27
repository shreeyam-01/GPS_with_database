# <img src="frontend/public/aayo.svg" width="38" alt=""> Aayo · आयो

<img src="frontend/public/valley-ride.svg" align="right" width="245" alt="A blue bus crossing Kathmandu Valley">

**Find a stop, see the next vehicle and plan a trip across Greater Kathmandu.**

[Open Aayo](https://shreyam1008.github.io/aayo/) · [नेपाली](https://shreyam1008.github.io/aayo/ne.html) · [Plan a trip](https://shreyam1008.github.io/aayo/app.html#/plan)

[**27 benchmark charts**](docs/benchmarks/README.md) · [115 timed trials, including failures](docs/benchmarks/iterations.md#how-to-read-the-evidence) · [Web and API decisions](docs/web-decisions.md)

[**Hosting targets for 500 Mbit/s and 1 Gbit/s**](#how-many-riders-and-gps-devices) ·
[**50,000 GPS devices at 5,000 reports/s in a separate HTTP test**](docs/benchmarks/iterations.md#the-gps-writer-and-the-map) ·
[**32–59% fewer bytes per fix and reply with streaming gRPC in Go**](docs/capacity.md#flow-control-on-a-dedicated-tracker)

In **Plan trip**, pin your starting point and destination. Search near a stop
or move the pin, then choose a boarding or alighting stop. Open **Walking
map** to see the approach. **Straight line** means a mapped path was
unavailable. Check road crossings and access on the ground. The
planner allows two extra minutes to reach a vehicle. Precise points stay
in memory. Only the stop pair is saved when you save a trip.

The [hosted web preview](docs/service.md#public-web-preview) runs the fleet
in a browser worker and supports offline downloads. Run the full server for
accounts, operator review, device ingestion and private suggestions.

Riders can use the map in English or Nepali for free, without signing in.
Operators register vehicles, assign GPS devices and check incoming reports.
The same server runs a local simulation without any hardware. There is no
booking or payment flow.

The [OpenStreetMap streets](docs/geography.md) are real. The [42 pilot
routes, 209 stop areas and fares](docs/network.md) are illustrative. Confirm
boarding points, operating patterns and prices with an operator before using
the system for travel.

<br clear="right">

[Try a trip](#try-a-trip) · [नेपालीमा यात्रा योजना](docs/windows.md#rider-guide-in-nepali) ·
[Connect a vehicle](docs/devices.md) ·
[सञ्चालकका लागि नेपालीमा](docs/devices.md#operator-guide-in-nepali) ·
[Capacity](docs/capacity.md) · [Architecture](docs/architecture.md) · [Deployment](docs/deployment.md) ·
[Verification](docs/verification.md)

## How many riders and GPS devices?

**What to test on a real host.** Allow room for new visitors and a full
refresh after a restart or reassignment. These targets passed local
[bandwidth-limited trials](docs/benchmarks/iterations.md#when-a-vehicle-changes-its-name)
and leave 30% of the link in reserve in the sizing model. They assume
one new guest per 50 polls. A cloud deployment still needs a busy-hour test.

| Sustained outbound link | Riders with 300 GPS | Riders with 2,000 GPS |
| --- | ---: | ---: |
| 500 Mbit/s, all files from the server | 10,000 | 3,000 |
| 500 Mbit/s, [90% of immutable bytes served by a cache](docs/capacity.md#serving-immutable-assets-elsewhere) | 18,000 | 4,000 |
| 1 Gbit/s, all files from the server | 20,000 | 6,000 |

Try the [bandwidth calculator](docs/benchmarks/iterations.md#budget-for-a-restart)
with your guest traffic and cache hit rate. A [name-only change](docs/benchmarks/iterations.md#when-a-vehicle-changes-its-name)
cut first-cycle traffic from 274 to 139 Mbit/s at 3,000 riders and 2,000 GPS devices.
At 15,000 riders and 300 devices, a [separate local nginx cache](docs/benchmarks/iterations.md#an-empty-nginx-cache)
cut first-cycle origin traffic from **456 to 214 Mbit/s**. Adding name
updates brought it to **102 Mbit/s**. All 1,200 guests requested the same
seven immutable files. The table uses a more conservative 90% hit model.
Measure actual CDN hits before raising capacity. Keep live and private
responses uncached.

**How fast was local polling?** At **160,000 rider feeds and 300 moving
GPS devices**, two separate one-minute tests each delivered **1.92 million
live updates and 1,800 authenticated GPS receipts**. The rider generator
used 64 shared connections. Initial fleets needed 1.84 Gbit/s and updates
about 745 Mbit/s for bodies alone. The compiled Bun server, SQLite, proxies
and load generator shared **four CPU equivalents and an 8 GiB limit**.
Compare [CPU, memory and missed requests at each rate](docs/benchmarks/pressure.svg)
and [which trials lasted the full minute](docs/benchmarks/minutes.svg).

| Workload | Rider feeds | Reporting devices | Measured result |
| --- | ---: | ---: | --- |
| [nginx + streaming GPS, 60 s](docs/benchmarks/iterations.md#did-tls-connections-get-reused) | 160,000 | 300 | Two passes · 32,000 reads/s · 0.64–0.68 ms read and 1.26–1.33 ms GPS p95 · 285–305 MiB group peak |
| [nginx + streaming GPS, 60 s](docs/benchmarks/iterations.md#did-tls-connections-get-reused) | 120,000 | 300 | Two passes at a client limit of 64 · 0.55–0.58 ms read and 1.07–1.19 ms GPS p95 · one run at 96 missed 21 slots |
| [nginx + streaming GPS, 20 s](docs/benchmarks/iterations.md#did-tls-connections-get-reused) | 200,000 | 300 | 40,000 reads/s over 64 shared connections · 509 of 512 jobs pending at peak · 2.31 Gbit/s for initial bodies |
| [Direct Bun TLS + streaming GPS, 60 s](docs/benchmarks/iterations.md#the-generator-queue) | 120,000 | 300 | Two passes · 0.45–0.52 ms read and 1.12–1.37 ms GPS p95 · 247–249 MiB group peak |
| [Direct Bun TLS + streaming GPS, 60 s](docs/benchmarks/iterations.md#did-tls-connections-get-reused) | 160,000 | 300 | One pass · 0.70 ms read and 1.60 ms GPS p95 · 287 MiB group peak |
| [Direct Bun TLS + streaming GPS, 20 s](docs/benchmarks/iterations.md#the-generator-queue) | 180,000 | 300 | 36,000 reads/s · 2.08 Gbit/s for startup bodies · 21 misses at 200,000 riders |
| [HTTPS JSON, 60 s](docs/capacity.md#a-minute-of-uninterrupted-updates) | 120,000 | 300 | 24,000 reads/s · 1.18 ms read p95 |
| [Streaming GPS gateway, 60 s](docs/capacity.md#riders-and-a-streaming-gps-gateway) | 120,000 | 300 | Prepared rider connections · 1.40 ms read and 1.98 ms GPS p95 |
| [HTTPS JSON, 60 s](docs/capacity.md#a-minute-of-uninterrupted-updates) | 20,000 | 2,000 | 4,000 reads/s · 1.00 ms read p95 |
| [nginx + streaming GPS, 60 s](docs/benchmarks/iterations.md#the-gps-writer-and-the-map) | 20,000 | 2,000 | 240,000 HTTPS reads · 12,000 gRPC receipts · 0.86 ms read and 0.94 ms GPS p95 |
| [Returning readers, 20 s](docs/capacity.md#retesting-the-initial-wave) | 130,000 | 300 | 26,000 reads/s with shared initial cursors · cold start filled the queue |
| [Larger fleet, 20 s](docs/capacity.md#increasing-riders-and-gps-together) | 30,000 | 2,000 | 6,000 reads/s · response bodies alone used 874 Mbit/s |
| [Moving GPS streams, 20 s](docs/benchmarks/iterations.md#the-gps-writer-and-the-map) | 1,000 | 10,000 | 1,000 gRPC receipts/s through a gateway · 1.19 ms GPS p95 |
| [GPS write test, 20 s](docs/benchmarks/iterations.md#the-gps-writer-and-the-map) | 1,000 | 50,000 | 5,000 reports/s over loopback HTTP · GPS p95 39.72 → 14.38 ms · all final timestamps verified |

Each row is a separate local test. Riders refreshed every five seconds over
shared connections. GPS devices reported every ten seconds. A [separate
HTTP/2 test](docs/capacity.md#an-edit-with-riders-connected) delivered a
fleet change to **20,000 open connections** with 300 devices on four CPU
equivalents. With [one TLS connection per rider and per tracker](docs/benchmarks/iterations.md#one-connection-per-rider-and-tracker),
**10,000 riders and 300 gRPC trackers** ran together. Separate runs passed
with **6,000 riders and 2,000 trackers** and [**1,000 riders and 5,000
trackers**](docs/capacity.md#individual-connections-for-both-riders-and-trackers).
These socket tests used stationary GPS points. Public riders
need no account. Signed-in sessions are capped at 4,096, including operators.

**What made the difference:** with 2,000 vehicles, a [five-second
update](docs/benchmarks/iterations.md#shared-compression) averaged **17,131 bytes**
with immediate Brotli and **15,772** after background compression,
versus **65,131** for ordinary full JSON. Median map
refresh on [throttled Chromium](docs/capacity.md#refreshing-a-visible-map)
fell from **367 to 179 ms**.

**Which HTTPS server?** At 24,000 reads/s, [Caddy, nginx and direct Bun
TLS](docs/benchmarks/iterations.md#what-if-bun-terminates-tls) used **2.52,
1.03 and 0.72 cores** respectively including the generator. Use nginx for
a busy rider site and Caddy for hardware mTLS. The direct control has
no rider access logging or deployment certificate rotation.

The tests used synthetic traffic on Linux. The [full report](docs/capacity.md)
includes the limits reached, unsuccessful experiments, hosting costs and
commands to repeat the measurements.

**How the GPS reaches the map.** A live server runs without a simulator.
Managed trackers and native driver apps can open a [gRPC stream](docs/devices.md#grpc-for-a-native-tracker)
or send [HTTPS JSON](docs/devices.md#send-a-gps-fix). Both use the same
assignment checks and SQLite writer. Use [mutual TLS and a device token](docs/deployment.md#mutual-tls-for-gps-hardware)
for managed units. The browser tracker uses a one-time pairing code.

With **2,000 separate mTLS connections**, the Go client exchanged **345
bytes per fix and reply** for JSON over HTTP/2 and **233 bytes** for a
gRPC stream. A [fixed flow-control window](docs/capacity.md#flow-control-on-a-dedicated-tracker)
cut the stream to **142 bytes** (97 up, 45 down). Streaming used more
memory. These figures include TLS on reused connections. A new connection
cost about 4.7–5.0 kB including the first reading. See the [comparison
with one RPC per fix](docs/capacity.md#gps-over-grpc-or-json).

**Should any part move to Go?** [Keep React and the Bun AOT server](docs/architecture.md#where-go-fits).
In a [matched sender test](docs/capacity.md#bun-and-go-gps-senders),
Bun and tuned Go both used **144 bytes** per update and reply on an open
gRPC stream. Go used less memory for a single tracker. With 80 ms of
simulated round-trip delay, a fresh connection took about **168 ms for
HTTPS JSON and 250 ms for gRPC** at p95. Try streaming on persistent
connections and JSON when the modem reconnects for most fixes.

## Run locally

### Shared service with an editable fleet

With Bun 1.5.0 and Node.js 24 LTS, run from the repository root:

```sh
bun install --frozen-lockfile
bun run local
```

Open [the map](http://127.0.0.1:31846/), [Plan trip](http://127.0.0.1:31846/plan)
or [Operator](http://127.0.0.1:31846/admin). Use `admin` and the private
password in `data/practice/operator-password` for the dashboard. Riders can
start without an account. All tabs share one SQLite fleet and one simulated
GPS feed. The 48-route catalogue and vehicle reports are for practice.

The command builds the web app and compiles the Bun server and GPS worker.
For subsequent starts use `./dist/aayo --practice`. Stop with `Ctrl+C`.
The fleet, credentials and operator edits persist. See [operating the local
service](docs/simulation.md#shared-local-service) for controls and recovery.

### Standalone demo

**Windows x64:** Sign in to GitHub, open the [successful build](https://github.com/shreeyam-01/GPS_with_database/actions/workflows/verify.yml?query=is%3Asuccess)
for the revision you trust and download **Aayo-Windows-x64** under **Artifacts**.
[Extract the zip and double-click Aayo-Demo.exe](docs/windows.md). This unsigned
review build includes the map and 530 vehicles. Click **Watch a bus** at Ratna
Park. Closing the console discards the demo database.
The [phone guide](docs/windows.md#use-a-phone) covers rider and sender
steps, including a private Android preview over USB.

### Run the demo from source

Use [Bun 1.5.0](https://bun.com/docs/installation) and Node.js 24 LTS for the
web toolchain. From the repository root:

```sh
bun install --frozen-lockfile
bun run demo
```

Open **<http://127.0.0.1:3000/>**. The first command installs the workspace;
the second builds the website and starts the demo from source. No tile key,
separate database server or map download is needed. `Ctrl+C` stops it.
Keep the demo on loopback: anyone who can reach an unconfigured demo can
use **Try demo operator**.

The default [530 simulated vehicles](docs/simulation.md#why-530) are about
10% of a **2012** estimate of regular-route vehicles in the Valley. There
is no verified current count here. Change the load with `SIM_FLEET` (0–2,000).
The default has 307 authenticated GPS senders and 223 vehicles without
tracking. Try [Panauti](http://127.0.0.1:3000/routes?line=B20) for an
untracked bus route, [Dhulikhel](http://127.0.0.1:3000/routes?line=B21)
for partial GPS and [Bhaktapur](http://127.0.0.1:3000/routes?line=B1) for
full equipment. Open the interval to see fleet details. **Recent traffic**
appears as readings accumulate. Open it for travel times by road section.

### Rider and operator guide

- Start with the public website in [English](http://127.0.0.1:3000/about)
  or [नेपाली](http://127.0.0.1:3000/ne). These links use the running local server.
- **Saved → Offline map** downloads [routes, streets, walking paths and the fare guide](docs/offline.md).
  **Save trip on device** stores a pair of stops locally. Anyone using that browser can see it.
- **Routes → Fares & discounts** explains [Bagmati fare bands, concessions and ID](docs/fares.md).
  Pilot trip prices are examples. If you opened the guide during a trip,
  **Back** returns to the ride with its walking directions.
- **Routes → Add or correct a route** sends a [community report](docs/community.md).
  Review from **Operator → Review route and stop reports**. Publication
  requires a checked catalogue update. Private driver notes are separate.
- See the [service model and native app roadmap](docs/service.md) for GPS coverage,
  traffic estimation, retention, field checks and public deployment requirements.

### Try a trip

On the map, search by stop, route or vehicle in English or Nepali. Tap a
stop name for its departure board or **Directions** beside it to set a
destination. If you haven't picked a starting stop, the planner asks for
one. You can choose a stop manually even if phone location is unavailable.

1. **Choose where to go.** In **Plan trip → Where to?**, enter
   **Naya Baneshwar**. The [list for New Baneshwor](http://127.0.0.1:3000/plan?to=new-baneshwor)
   shows 56 places to board a direct ride. Pick **Babar Mahal** to compare
   five routes. No route code or location permission is needed.
2. **Check which bus to take.** Open **Where to board** on B12. Look for
   the Banepa Tindobato sign. After Babar Mahal the next stop is Buddhanagar,
   then New Baneshwor. **Departs** is the estimate at your stop; **Arrives**
   is for where you get off. If no time appears, check the route or reverse the trip.
3. **Follow the ride.** Tap **Track** on a timed trip, a departure or an
   approaching bus on the map.
   After departure, **Board at Babar Mahal** clears and **Get off at New
   Baneshwor** stays on the card. With a recent signal the card shows how
   many stops remain. Wait for a full stop before getting off.
   If the guide says **Check departures**,
   return to the list for a fresh time. Drag the phone panel up for the
   stops or down for the map.
4. **Try the return trip.** Choose **Back → Swap stops**, then a B12
   towards Ratna Park. Open **Vehicles**. The buses that can pick you up
   appear first, in departure order. Choose another one marked **Board at
   New Baneshwor**. Its time and marker change. **Get off at Babar Mahal**
   stays on the card.

On the departure board, **Due** means less than 35 seconds by the latest
estimate. A vehicle can [pass your stop between GPS updates](docs/verification.md#when-a-bus-runs-slowly-or-passes-a-stop).
Check its sign and wait for it to stop at the designated boarding point.
Tap the service status at the top of the map, **Simulation** in the demo,
to see how Aayo estimates times and when it stops showing them.
If you switch apps or reconnect, wait for **Checking GPS…** to finish.
If the bus goes off route or its signal is delayed or missing, tap
**Other departures** when offered. Choose a vehicle marked **Board at**
your stop. Use **Back** to compare other routes.

The links here open the source demo on port 3000. For Windows, use the
address printed by `Aayo-Demo.exe` and select the same stops in the app.

#### More trips to try

- **Start at a stop.** Search **Koteshwor** and choose **Where to? →
  Tinkune** to compare [six direct lines](http://127.0.0.1:3000/plan?from=koteshwor&to=tinkune&direct=true).
  **Direct** shows places you can reach in one vehicle. **All stops**
  includes trips with changes. A route stays listed even without a fresh
  GPS estimate in that direction.
- **Change vehicles.** For [Sankhu → Aakashdhara](http://127.0.0.1:3000/plan?from=sankhu&to=aakashdhara),
  take B8 to Chabahil and M6 from there. Tap **Chabahil** on the map to
  preview the connection. **Back** shows the whole trip, including four
  minutes to change. Once you're at Chabahil and ready to board, select
  **Rides from here** on the B8 card or in the trip list. This starts a
  new search from now. Using it earlier may show a ride you can't catch.
  If only **First ride to Chabahil** has times, its estimates and fare
  cover that ride alone. Confirm onward service before boarding.
- **Explore the edges.** In **Routes → Coverage**, choose **East →
  Nagarkot** or **West → Pipalmod**. At Pipalmod try **Where to? → All
  stops → Banepa Tindobato** to cross the Valley. When a search has no
  match, **Browse route ends** keeps your starting stop.
- **Inspect a vehicle.** Tap **Watch a bus** or **Watch a vehicle**,
  or search `demo-0001` in the demo.
  Scroll for remaining distance, report age and stops. Tap the same
  marker to return to the card. **Show full route → Reverse direction**
  shows the whole line the other way. In crowded places zoom in, hide
  vehicles under **Map layers** or choose a departure from the list.

#### Nearby and saved stops

Tap **Find my nearest stop** to compare direct rides from stops within
5 km. If **Nearest stop** on the map opens a stop automatically, tap
the distance by its name for alternatives. The chooser ranks stops by
straight-line distance. Select one to check mapped paths in **Plan trip**.
Rider coordinates stay in the
browser. Aayo [loads nearby streets](docs/geography.md#downloads-and-browser-delivery)
as you move the map. These requests reveal the area in view to the host.

**Saved** keeps guest bookmarks in this browser. **Sign in → Sign up**
creates a rider account in the language you’re using. To sync your guest
bookmarks, choose **Saved → Copy to my account**. Set a home stop, vehicle
type and language in **My account**. The last eight stops selected from
search sync across signed-in devices. See [accounts and privacy](docs/accounts.md)
to clear activity, change a password or delete an account.

### Try the fleet

Open [the operator portal](http://127.0.0.1:3000/admin) and select **Try
demo operator**. Choose **Routes**, search `Baneshwor` and open B1. Check
both directions and the vehicles assigned to that route. **Add vehicle**
registers a test vehicle under **Actual**. A vehicle keeps its type and
follows its assigned route both ways.

Choose **Set up GPS → Pair sender → Get pairing code**. Open `/tracker` on
the same computer, enter the ten digits and choose **Pair device**.
Check the vehicle and route. **Cancel
and disconnect** ends the exercise without requesting location. See
[mounted phones](docs/tracker.md) for sharing and [devices](docs/devices.md)
for hardware, reassignment and token rotation.

**Fleet locations are public.** Only use authorized equipment. A phone sends
readings after explicit activation while the page is visible. Use a private
live HTTPS installation for a separate phone; keep the loopback demo private.
Before installation, [show the crew what riders can see](docs/devices.md#show-the-crew-first)
and practise stopping the feed. Review the [driver guide](docs/tracker.md#driver-guide) or
[चालकका लागि नेपालीमा](docs/tracker.md#driver-guide-in-nepali) together.
If a vehicle will skip stops, [disable its feed and notify riders](docs/devices.md#when-a-vehicle-will-skip-stops).

### Rehearse live GPS without hardware

To test hundreds of readers with a separate authenticated sender process,
see the [GPS worker](docs/service.md#standalone-gps-worker).

After installing dependencies, run:

```sh
bun run build
bun run build:server
bun run rehearse
```

In about a minute, [the rehearsal](docs/simulation.md#rehearse-the-compiled-live-server)
registers 530 test senders, drives them along all 42 routes and checks the
public feed, a restart and an online backup restored to a new file. It
starts its own compiled live server on this computer and removes the test
databases on exit. It requires no deployment, credentials or GPS receiver.
To [follow every vehicle to both terminals](docs/simulation.md#follow-every-vehicle-to-both-terminals)
and check every scheduled stop, run `bun run rehearse --full` instead.
Allow about 193 minutes.

To check hardware authentication on Linux with Caddy, OpenSSL and
Python 3.11+, run `bun run build:worker` and `bun run smoke:mtls`.
The [local test](tools/mtls-smoke.py) creates disposable certificates and sends
the worker's report through the [GPS proxy](deploy/Caddyfile.gps).
For [gRPC](docs/deployment.md#enable-grpc-for-trackers), install
`grpcio-tools` in the test Python environment and run `bun run smoke:grpc`.
Append `--nginx` to either smoke command to test the [split deployment](docs/deployment.md#nginx-for-riders)
with nginx on `PATH`.

### Try a private suggestion

1. In a second browser profile, open [the inbox](http://127.0.0.1:3000/inbox)
   and sign up as a test driver. Share the username with the operator.
2. In the operator portal, open **Vehicles → Simulated** and select
   **Suggestions** for `demo-0001`. Invite that username as **Driver**.
   A company can use **Fleet office** with a separate authorized account.
3. In the driver's browser, **Refresh → Accept on this device**. On the
   [vehicle card](http://127.0.0.1:3000/?line=B1&vehicle=demo-0001), choose
   **Leave a private suggestion** and send a test note. No rider login or
   location is required. If you opened the form during a trip, **Back to
   vehicle** returns to the selected ride in the same tab.
4. While parked, the driver can use **Read suggestions** in the same
   browser. The operator can manage the invitation and print a sign on
   HTTPS. Only the enrolled browser holds the reading key. See the
   [setup, privacy and recovery limits](docs/suggestions.md).

## Build, develop and deploy

```sh
bun run build
bun run build:server
./dist/aayo --demo
```

`bun compile` uses Bun's experimental ahead-of-time compiler. Keep **both**
`dist/aayo` and `frontend/dist` from the same build. The executable loads its
web files at startup. Stop the demo before using the same port for another run.
For hot reload, `bun run dev` starts Vite at <http://127.0.0.1:5173/> and
proxies API requests to the watched demo on port 3000. If another app uses
5173, run `bun run dev --port 5174` and open <http://127.0.0.1:5174/>.

| Setting | Default or requirement |
| --- | --- |
| Mode | `--demo` enables simulation; omitting it selects live GPS. `--api-only` skips the web files. |
| `ADMIN_PASSWORD` | Required in live mode: 16–256 characters. A configured password also disables the demo shortcut. The reserved username is `admin`. |
| `HOST`, `PORT` | `127.0.0.1`, `3000`. Keep Bun private behind the HTTPS proxy. |
| `APP_ORIGIN` | `http://127.0.0.1:PORT` locally. Use the exact public HTTPS origin in service. |
| `GPS_MTLS_PORT` | Optional private [hardware JSON port](docs/deployment.md#mutual-tls-for-gps-hardware), e.g. `3001`. Enables pairing-only phone uploads on the public site. |
| `GPS_GRPC_PORT` | Optional private [gRPC port](docs/deployment.md#enable-grpc-for-trackers), e.g. `3002`. Requires `GPS_MTLS_PORT` and the GPS proxy. |
| `DB_PATH` | `data/demo.sqlite` or `data/live.sqlite`. A file belongs permanently to one mode. Use `:memory:` only for disposable tests. |
| `WEB_ROOT` | `frontend/dist`, relative to the process working directory unless absolute. |
| `NETWORK_PATH` | Optional [validated JSON catalogue](docs/network.md#supply-an-operator-catalogue). Both modes default to pilot data. |
| `SIM_FLEET` | `530` in demo; ignored in live mode. |
| `SIM_GPS_PERCENT` | Optional 0–100 on each route, rounded up. Omit for mixed coverage. |
| `SIM_PROFILE` | `traffic` by default. `scheduled` for repeatable timetable checks. |
| `SIM_GAPS` | `1` introduces radio gaps in the traffic profile; `0` sends continuously. |

**Before opening live service**, obtain permission to publish positions,
verify the catalogue and test the actual device. Follow the [Linux deployment
guide](docs/deployment.md) for a non-root systemd service, nginx for
rider HTTPS, Caddy for managed GPS,
private configuration, HTTPS and rollback. The compiled process reads
environment variables; supply them through the service manager. Use one
server per local SQLite database. Check [readiness and retention](docs/maintenance.md)
and rehearse [backup and recovery](docs/backup.md).

## Code and checks

| Location | Responsibility |
| --- | --- |
| [frontend](frontend/src) | React, Tailwind, TanStack Router and Query, Canvas map, accounts, mounted sender and TanStack Table fleet views |
| [backend](backend/src) | Hono on Bun, Zod input validation, SQLite, role checks, device reports, simulator and web responses |
| [packages/transit](packages/transit/src) | Shared types, route geometry, stop departures, transfer planning and bundled pilot |
| [tools](tools) · [e2e](e2e) | Geography generation, backup, benchmarks, reference schedules, live smoke test and Playwright journeys |

See [how a fix reaches the rider](docs/architecture.md#one-gps-report),
[how to migrate from the Flask starter](docs/architecture.md#moving-from-the-starter),
and the [verification guide](docs/verification.md) for the full command sequence.
`bun run check` runs TypeScript and Biome; `bun run test:unit` exercises
the workspace. After building the site and server, use `bun run capacity 10 300`
on Linux with systemd and cgroup v2 for an isolated [rider and GPS trial](docs/capacity.md).
With Caddy and OpenSSL, `bun run capacity 10 300 https-recovery 500`
adds new guests and a fleet edit on a [simulated 500 Mbit/s link](docs/capacity.md#limiting-outbound-traffic).
`bun run capacity 10 300 https-grpc` tests [HTTPS riders and streaming GPS](docs/capacity.md#riders-and-a-streaming-gps-gateway)
together over loopback. Add `--nginx` to change the rider proxy. See
[the three HTTPS controls](docs/benchmarks/iterations.md#rider-https) for `--direct`.
`bun run capacity:replay` checks both web formats against the complete
fleet and compares SQLite writes in memory and on disk. The
[600-device benchmark](docs/performance.md#repeat-the-backend-benchmark)
measures the default full feed separately.

## Data and notices

Map and pilot geographic data **[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)**,
distributed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
See [map provenance and rebuilding](docs/geography.md) and
[pilot sources and rights](docs/network.md#sources-and-rights). The service
information dialog links to the data and the built site's `/licenses.txt`
for JavaScript, styles and fonts. The repository has no declared application
code license. Third-party data and software retain their own terms.
