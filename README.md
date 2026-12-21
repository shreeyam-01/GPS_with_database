# <img src="frontend/public/aayo.svg" width="38" alt=""> Aayo · आयो

<img src="frontend/public/valley-ride.svg" align="right" width="245" alt="A blue bus crossing Kathmandu Valley">

**Find a stop, see the next vehicle and plan a trip across Greater Kathmandu.**
Riders can use the map in English or Nepali for free, without signing in.
Operators register vehicles, assign GPS devices and check incoming reports.
The same server runs a local simulation without any hardware. There is no
booking or payment flow.

The [OpenStreetMap streets](docs/geography.md) are real. The [40 pilot
routes, 192 stop areas and fares](docs/network.md) are illustrative. Confirm
boarding points, operating patterns and prices with an operator before using
the system for travel.

<br clear="right">

[Try a trip](#try-a-trip) · [नेपालीमा यात्रा योजना](docs/windows.md#rider-guide-in-nepali) ·
[Connect a vehicle](docs/devices.md) ·
[Architecture](docs/architecture.md) · [Deployment](docs/deployment.md) ·
[Verification](docs/verification.md)

## Run locally

**Windows x64:** Sign in to GitHub, open the [successful build](https://github.com/shreeyam-01/GPS_with_database/actions/workflows/verify.yml?query=is%3Asuccess)
for the revision you trust and download **Aayo-Windows-x64** under **Artifacts**.
[Extract the zip and double-click Aayo-Demo.exe](docs/windows.md). This unsigned
review build includes the map and 530 vehicles. Click **Watch a bus** at Ratna
Park. Closing the console discards the demo database.
The [phone guide](docs/windows.md#use-a-phone) covers rider and sender
steps, including a private Android preview over USB.

### Run from source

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
Every unit sends authenticated HTTP reports, including when the app runs
from the compiled binary.

### Try a trip

1. Start with a stop. Search **Naya Baneshwar**, select **Where to?** and
   choose **Koteshwor**. Or open **Plan trip** and select a saved, nearby
   or mapped stop. **Direct** shows places you can reach in one vehicle.
   **All stops** includes destinations where you may have to change.
   If the fastest trip includes a change, tap **Direct** when available
   to compare rides in one vehicle.
2. Compare the four lines from [Koteshwor to Tinkune](http://127.0.0.1:3000/plan?from=koteshwor&to=tinkune&direct=true).
   Check the destination sign and **Where to board**. **Departs** is the
   estimated time at your stop; **Arrives** is for where you get off.
   **After turnaround** means a later simulated run. A line stays listed
   even if there is no fresh GPS estimate in that direction.
3. Tap an approaching vehicle on the map to see when it leaves your stop.
   On a planned trip, the card also shows where to get off or change.
   After the estimated departure, the boarding instruction clears and
   your destination stays on the card. Tap the same vehicle again to
   return to the card. Scroll down for the remaining distance, report
   age and stop list. Choose **Show full route → Reverse direction** for
   the return trip. **Watch a bus** picks a moving demo vehicle. Search
   `demo-0001` to follow a particular one.
4. Open [Sankhu → Aakashdhara](http://127.0.0.1:3000/plan?from=sankhu&to=aakashdhara).
   The pilot uses B8 to Chabahil and M6 from there. Tap **Chabahil** on
   the map to open the connecting ride. **Back** keeps both ends of the trip.
   The planner allows four minutes to change. Once you're ready to board
   at Chabahil, tap **Rides from here** on the B8 card or beside the change
   in the trip list. You'll see departures from Chabahil to Aakashdhara
   even after the first bus has left Sankhu.
   On a phone, drag the handle up for the list or down for the map.
   Zoom in to pick another stop along the route.
   Small dots may have no room for a separate button. You can also hide
   vehicles under **Map layers** or open a ride from the list.
5. Open **Routes → Coverage** to see where the lines end. Choose **East →
   Nagarkot** or **West → Pipalmod** to see departures. The pilot groups
   outer terminals by direction from Ratna Park. At Pipalmod try **Where
   to? → All stops → Banepa Tindobato** to plan a trip across the Valley.
   When a destination search has no match, **Browse route ends** keeps
   your starting stop.
6. Know the destination first? In **Plan trip → Where to?**, enter
   **Naya Baneshwar**. The [list of starting stops](http://127.0.0.1:3000/plan?to=new-baneshwor)
   shows 39 places with a direct ride. Pick **Babar Mahal** to compare
   three routes, or tap **Find my nearest stop** to compare direct rides
   from stops within 5 km. When you use **Nearest stop** on the map and a
   stop opens automatically, tap the distance beside its name to see
   alternatives. Distances are straight-line estimates. Check the walking
   route. Location is optional and rider coordinates stay in the browser.
   Aayo [loads nearby streets](docs/geography.md#downloads-and-browser-delivery)
   as you move the map. These requests reveal the area in view to the host.
7. Bookmark a stop or route. **Saved** works on this device as a guest.
   **Sign in → Sign up** creates a rider. Copy guest bookmarks explicitly
   and set a home stop, preferred vehicle type and language in **My account**.
   The last eight stops selected from search sync across signed-in devices.
   See [accounts and privacy](docs/accounts.md) to clear activity, change a
   password or delete an account.

### Try the fleet

Open [the operator portal](http://127.0.0.1:3000/admin) and select **Try
demo operator**. Choose **Routes**, search `Baneshwor` and open B1. Check
both directions and the vehicles assigned to that route. **Add vehicle**
registers a test vehicle under **Actual**. A vehicle keeps its type and
follows its assigned route both ways.

Choose **Set up GPS → Get pairing code**. Open `/tracker` on the same
computer, enter the ten digits and check the vehicle and route. **Cancel
and disconnect** ends the exercise without requesting location. See
[mounted phones](docs/tracker.md) for sharing and [devices](docs/devices.md)
for hardware, reassignment and token rotation.

**Fleet locations are public.** Only use authorized equipment. A phone sends
readings after explicit activation while the page is visible. Use a private
live HTTPS installation for a separate phone; keep the loopback demo private.

### Rehearse live GPS without hardware

After installing dependencies, run:

```sh
bun run build
bun run build:server
bun run rehearse
```

In about a minute, [the rehearsal](docs/simulation.md#rehearse-the-compiled-live-server)
registers 530 test senders, drives them along all 40 routes and checks the
public feed, a restart and an online backup restored to a new file. It
starts its own compiled live server on this computer and removes the test
databases on exit. It requires no deployment, credentials or GPS receiver.
To [follow every vehicle to both terminals](docs/simulation.md#follow-every-vehicle-to-both-terminals)
and check every scheduled stop, run `bun run rehearse --full` instead.
Allow about 155 minutes.

### Try a private suggestion

1. In a second browser profile, open [the inbox](http://127.0.0.1:3000/inbox)
   and sign up as a test driver. Share the username with the operator.
2. In the operator portal, open **Vehicles → Simulated** and select
   **Suggestions** for `demo-0001`. Invite that username as **Driver**.
   A company can use **Fleet office** with a separate authorized account.
3. In the driver's browser, **Refresh → Accept on this device**. On the
   [vehicle card](http://127.0.0.1:3000/?line=B1&vehicle=demo-0001), choose
   **Leave a private suggestion** and send a test note. No rider login or
   location is required.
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
| `DB_PATH` | `data/demo.sqlite` or `data/live.sqlite`. A file belongs permanently to one mode. Use `:memory:` only for disposable tests. |
| `WEB_ROOT` | `frontend/dist`, relative to the process working directory unless absolute. |
| `NETWORK_PATH` | Optional [validated JSON catalogue](docs/network.md#supply-an-operator-catalogue). Both modes default to pilot data. |
| `SIM_FLEET` | `530` in demo; ignored in live mode. |

**Before opening live service**, obtain permission to publish positions,
verify the catalogue and test the actual device. Follow the [Linux deployment
guide](docs/deployment.md) for a non-root systemd service behind Caddy,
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
the workspace. [Performance measurements](docs/performance.md) use a
separate 600-device workload.

## Data and notices

Map and pilot geographic data **[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)**,
distributed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
See [map provenance and rebuilding](docs/geography.md) and
[pilot sources and rights](docs/network.md#sources-and-rights). The service
information dialog links to the data and the built site's `/licenses.txt`
for JavaScript, styles and fonts. The repository has no declared application
code license. Third-party data and software retain their own terms.
