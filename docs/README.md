# Aayo documentation

[Project home](../README.md) · [Open the map](https://shreyam1008.github.io/aayo/app.html#/) ·
[नेपाली](https://shreyam1008.github.io/aayo/ne.html) · [License](../LICENSE)

## Choose a starting point

| I want to… | Start here |
| --- | --- |
| Find a stop, follow a vehicle or change rides | [Rider walkthrough](walkthrough.md) · [नेपाली](windows.md#rider-guide-in-nepali) |
| Save a trip and use it offline | [Offline map](offline.md) · [Fares and discounts](fares.md) · [Accounts](accounts.md) |
| Understand a missing arrival estimate | [GPS coverage and traffic](service.md) · [Boarding points](network.md#where-to-board) |
| Try the operator dashboard | [Windows demo](windows.md) · [Local practice](simulation.md#operator-walkthrough) · [सञ्चालकका लागि](devices.md#operator-guide-in-nepali) |
| Connect an authorized sender | [Mounted phone](tracker.md) · [चालकका लागि](tracker.md#driver-guide-in-nepali) · [Hardware and protocol reference](devices.md) |
| Correct a route or contact a driver | [Route reports and review](community.md) · [Private suggestions](suggestions.md) |
| Check the data | [Pilot and operator catalogues](network.md) · [OpenStreetMap sources and rebuilding](geography.md) |
| Explore the implementation | [Find the code](#find-the-code) · [Architecture](architecture.md) · [Web and API decisions](web-decisions.md) |
| Verify a build or run a benchmark | [Release checks](verification.md#run-the-release-checks) · [Performance](performance.md) · [Charts](benchmarks/README.md) · [Capacity experiments](capacity.md) |
| Prepare an authorized service | [Field checklist](verification.md#before-a-field-trial) · [Linux and HTTPS](deployment.md) · [Maintenance](maintenance.md) · [Backup and restore](backup.md) |

## Choose a mode

The [pilot](network.md) is illustrative. Every simulation uses synthetic
positions. The number of registered vehicles can exceed the number sending GPS.

| Mode | How to start | Fleet and storage |
| --- | --- | --- |
| [Web preview](service.md#public-web-preview) | [Open in a browser](https://shreyam1008.github.io/aayo/) | Each tab simulates 42 routes, 530 vehicles and 307 senders. Bookmarks and offline files stay in the browser. |
| [Source demo](simulation.md#in-process-demo) | `bun run demo` | Same pilot, one shared simulation on `127.0.0.1:3000`. Local state in `data/demo.sqlite`. Demo operator shortcut enabled by default. |
| [Windows x64](windows.md) | `Aayo-Demo.exe` | Same pilot, embedded website, temporary database and a free loopback port. |
| [Practice](simulation.md#shared-local-service) | `bun run local` | 48 routes, 210 stop areas, 530 vehicles and 306 initial senders. Editable fleet, separate worker and persistent private files on `127.0.0.1:31846`. |
| [Live](deployment.md) | `./dist/aayo` on an authorized installation | No simulator. Requires operator credentials and configured senders. Supply a verified catalogue before service. |

### Build and run

Install [Bun 1.5.0](https://bun.com/docs/installation) and Node.js 24 LTS.
From the repository root, run `bun install --frozen-lockfile` once. The
[quick start](../README.md#run-locally) includes the clone command.

```sh
bun run build:all
./dist/aayo --demo
```

`build:all` builds the local website and compiles the server and GPS worker
using Bun's experimental ahead-of-time compiler. Keep `frontend/dist`,
`dist/aayo` and `dist/aayo-gps` from the same build. Open
[the map](http://127.0.0.1:3000/) and check that
[/healthz](http://127.0.0.1:3000/healthz) reports `demo`. Stop with
`Ctrl+C`. To use the same build for practice, run `./dist/aayo --practice`.
Each mode owns a separate database. Keep practice credentials and the
matching database together and private.

Other useful commands:

| Command | Purpose |
| --- | --- |
| `bun run dev` | Hot reload at [127.0.0.1:5173](http://127.0.0.1:5173/) with a watched demo API on port 3000. Stop any other demo first. `bun run dev --port 5174` changes the web port. Use a built site for offline downloads. |
| `bun run build:pages` | Build the static simulation under `dist/pages/aayo/`. Test locally with `bun run test:pages` after installing Chromium. |
| `bun run build:portable` | Embed the website in a single demo executable for the current platform. See [Windows packaging](windows.md#verify-or-rebuild). |
| `bun run check` · `bun run format` | Check both TypeScript projects, lint with zero warnings and check formatting, or apply automatic fixes. [Bun configuration](../bunfig.toml) covers promises, accessibility and unsafe values in application code. |
| `bun run check:aot` · `bun run check:data` | Check the three native entry points, or validate the bundled maps, catalogue and published figures offline. |
| `bun run network:check` | Validate the active catalogue. `bun run network:export` prints the bundled pilot as JSON. |
| `bun run verify` | Run the [Linux release checks](verification.md#run-the-release-checks), including a temporary live server, restart and restore. This does not publish a build. |

### Settings and local data

These [settings](../backend/src/config.ts) apply to demo and live servers.
Use a clean environment for local trials. The [example environment file](../.env.example)
is a template for an authorized live service. The compiled binary reads
the process environment. Keep credentials out of the checkout and shell history.

| Setting | Default or requirement |
| --- | --- |
| Server flags | `--demo` starts simulation. With no mode flag the server expects live GPS. `--api-only` skips web files. Use `--practice` alone. |
| `HOST`, `PORT`, `APP_ORIGIN` | `127.0.0.1`, `3000`, `http://127.0.0.1:PORT`. Live deployments use the exact HTTPS origin and keep the server private. |
| `ADMIN_PASSWORD` | Required in live mode, 16–256 characters. Setting it in demo mode disables the operator shortcut. Username: `admin`. |
| `DB_PATH` | `data/demo.sqlite` or `data/live.sqlite`. `:memory:` discards data on exit. Never reuse a file across modes. |
| `WEB_ROOT`, `NETWORK_PATH` | `frontend/dist` and the bundled pilot. Use an absolute path for an [operator catalogue](network.md#supply-an-operator-catalogue). |
| `GPS_MTLS_PORT`, `GPS_GRPC_PORT` | Optional separate private [hardware JSON](deployment.md#mutual-tls-for-gps-hardware) and [gRPC](deployment.md#enable-grpc-for-trackers) ports. gRPC requires the hardware port. |
| `SIM_FLEET`, `SIM_GPS_PERCENT` | Demo: 530 vehicles by default (0–2,000). Omit the percentage for mixed coverage or set 0–100, rounded up per route. |
| `SIM_PROFILE`, `SIM_GAPS` | Demo: `traffic` with radio gaps (`1`). Use `0` for continuous reporting or `scheduled` for repeatable timetables. |

Practice uses `PORT` and `PRACTICE_DIR` with [different defaults](simulation.md#shared-local-service).
To reset it safely, point it at a new empty private directory. Never replace
an individual credential file. The Windows demo ignores deployment settings.

## Find the code

The server and browser share [transit types](../packages/transit/src/types.ts).
The browser reads the active route catalogue over HTTP. The bundled network
is imported separately by the server, so an operator can change the catalogue
without rebuilding the rider app.

| Follow a task | Entry points | Check the behavior |
| --- | --- | --- |
| Start the service | [CLI](../backend/src/main.ts) → [server](../backend/src/server.ts) → [HTTP API](../backend/src/api.ts) | [API tests](../backend/test/api.test.ts) · [live smoke test](../tools/live-smoke.ts) |
| Receive a position | [JSON](../backend/src/api.ts) or [gRPC](../backend/src/gps-rpc.ts) → [writer](../backend/src/telemetry.ts) → [fleet](../backend/src/fleet.ts) and [traffic](../backend/src/traffic.ts) | [Writer tests](../backend/test/telemetry.test.ts) · [gRPC tests](../backend/test/gps-rpc.test.ts) |
| Refresh the map | [Public frame](../backend/src/feed.ts) → [shared format](../packages/transit/src/feed.ts) → [queries](../frontend/src/queries.ts) → [map](../frontend/src/map/TransitMap.tsx) | [Feed tests](../backend/test/feed.test.ts) · [motion](../e2e/motion.spec.ts) |
| Find a trip | [Search](../frontend/src/search.ts) → [rider controls](../frontend/src/rider) → [arrivals](../packages/transit/src/arrivals.ts) and [planner](../packages/transit/src/planner.ts) | [Stop pairs](../tools/check-journeys.ts) · [boarding and transfers](../e2e/discovery.spec.ts) |
| Save offline files | [Map assets](../frontend/map-assets.ts) → [manifest](../frontend/src/offline/manifest.ts) → [storage](../frontend/src/offline/storage.ts) and [service worker](../frontend/public/offline-worker.js) | [Offline journeys](../e2e/offline.spec.ts) |
| Manage the fleet | [Dashboard](../frontend/src/admin) → [pairing](../backend/src/pairing.ts) → [phone sender](../frontend/src/tracker) or [practice worker](../backend/src/gps-worker.ts) | [Pairing](../e2e/pairing.spec.ts) · [practice](../e2e/practice.spec.ts) |
| Build the public preview | [Static pages](../backend/src/pages.ts) → [browser simulation](../frontend/src/preview.worker.ts) | [Preview on phone and desktop](../e2e/pages.preview.ts) |
| Measure capacity | [Trial series](../tools/benchmarks/run.ts) → [load driver](../tools/benchmarks/capacity.ts) · [replay](../tools/benchmarks/replay.ts) · [chart generator](../tools/benchmarks/charts.ts) | [One nginx service](benchmarks/nginx.md) · [Earlier trials](benchmarks/iterations.md) · [Recorded data](benchmarks/trials.csv) |

For the older Flask layout, see [moving from the starter](architecture.md#moving-from-the-starter).
For changes to the application or use beyond local evaluation, see
the [license and permission process](../README.md#license).
