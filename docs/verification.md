# Verify Aayo

Use a checkout you trust, Bun 1.5.0, Node.js 24 LTS and Python 3.12 or
newer on Linux. Run from the repository root without production credentials
or a live database. The [CI workflow](../.github/workflows/verify.yml) runs
these checks on Ubuntu 24.04:

```sh
bun install --frozen-lockfile
bun run check
python3 tools/geography/check.py
bun run network:check
bun run test:unit
bun run test:journeys
bun run build
bun run build:server
bun run smoke:live
bunx playwright install --with-deps chromium firefox webkit
bun run test:e2e
```

The Playwright install downloads browsers and can request administrator
access for OS packages. If the libraries are already present, omit
`--with-deps`. Run the tests as a normal user. Rebuild **both** outputs
after editing the server, shared package or website. The last two test
commands exercise `dist/aayo` and `frontend/dist` from disk.

## What each check establishes

| Check | Evidence |
| --- | --- |
| `check` | TypeScript and Biome check the workspace, scripts and browser tests. |
| [Map validator](../tools/geography/check.py) | Checks bounds, paths, landmarks, place and road labels, coverage and compressed sizes offline. [Rebuild the map](geography.md#rebuild) separately to reproduce the extract. |
| [Catalogue checker](network.md#supply-an-operator-catalogue) | Validates the bundled or supplied JSON, including IDs, coordinate order, geometry, spacing and display contrast. An operator must verify the actual service. |
| `test:unit` | Exercises route projection, arrivals, transfers, storage, roles, device changes, cleanup, backup, shutdown and client state. Some tests start a loopback HTTP service or child process. |
| [Reference journeys](../tools/check-journeys.ts) | Compares the fastest trip for every ordered pair of pilot stops against a separate search over the [simulator schedules](simulation.md#check-the-journeys). Uses a fixed instant and calls the fleet store directly. |
| [Live smoke test](../tools/live-smoke.ts) | Starts the compiled live server on loopback with a temporary file database, generated credentials and synthetic readings. Checks mode separation, role enforcement, authenticated HTTP ingestion, public positions, notices and persistence across a restart. Old sessions must expire. |
| [Browser journeys](../e2e) | Starts the compiled demo at `127.0.0.1:32921` with in-memory SQLite and 600 simulated units. Checks the rider map, English and Nepali search, bookmarks, accounts in separate browser contexts, operator changes, tracker and recovery from incomplete feeds. |

The [Playwright configuration](../playwright.config.ts) uses one worker and
refuses to reuse an existing listener. Keep port 32921 free. For a targeted
run use `bun run test:e2e --project=phone e2e/service.spec.ts`. Traces,
screenshots and video are off to keep test passwords and one-time device
tokens out of recordings. Avoid enabling request logging on these flows.

## Local results · 2026-12-20

Tested on Linux x86-64 with Bun `1.5.0+9749a871a`, SQLite 3.54.1, Node
24.22.0, Python 3.14.4 and Playwright 1.66.1.

- At `d0cf71b`, frozen install, type and style checks, both builds and the
  live smoke test passed. The Bun build compiled 140 modules; Hono and Zod
  still compile some regular expressions at runtime. Rebuilding on this
  host reproduced all 17 web files and the [server binary](performance.md)
  byte for byte.
- **98 tests passed**, with 30,220 assertions across 13 files. The watched
  development server restarted on an edit, exited on Ctrl+C and stopped its
  companion when either port was occupied.
- **156 browser tests passed** in 4.1 minutes, with one worker, no retries
  and 39 cases in each of the four projects below. An earlier run before the
  development watcher change also passed all 156 cases. The local runs used
  preinstalled browsers and skipped Playwright's host dependency validation.
- **530 simulated units, 20,880 timed journeys and 51,746 rides.** The largest
  difference from the reference arrival was 4.67 ms at `2026-01-01T00:00:00Z`.
  Each boarding and arrival placed the assigned unit within one metre of the
  stop. Every change allowed at least four minutes. These are checks of the
  model against its own service assumptions.
- Regenerating the two map layers and pilot network from the 1 January 2026
  Geofabrik PBF reproduced the checked-in files. The [pilot](network.md)
  has 24 lines, 145 stops and 59 interchanges. A separate one-line, 20-stop
  operator fixture also passed the checker.
- Separate migration checks backed up and restored databases created with
  schema versions 1, 2 and 3 (`0a23866`, `1655704`, `8156610`), then opened
  each with the [version 4 migration](../backend/src/database.ts).
- A local HTTPS rehearsal used Caddy 2.11.9, a temporary certificate and
  a live process. It covered readiness, the rider page, gzip, an ETag
  revalidation, a secure cookie, device provisioning, telemetry and an
  anonymous read. All nine access entries omitted request details and
  response headers. `caddy validate` passed; `systemd-analyze verify` passed
  on a copy of the unit pointing to the local executable. Public DNS,
  certificate renewal and startup on a production host remain untested.
- [Load, transfer sizes and browser timings](performance.md) are separate
  measurements. The hosted workflow has no performance thresholds.

### Interpreting browser results

The four headless projects use Chromium 161.0.8219.4, a touch-enabled
390 × 844 Chromium viewport at device scale factor 2, Firefox 162.0.1 and
WebKit 27.2. Additional Chromium checks covered 320 × 568, 640 × 360
landscape and 1440 × 900. [Automated accessibility checks](../e2e/accessibility.spec.ts)
cover selected WCAG 2.0 and 2.1 A/AA rules with axe, horizontal overflow
and focus. They cannot establish full accessibility or usability with a
screen reader.

The [mounted sender test](../e2e/tracker.spec.ts) supplies browser
geolocation events and sends real authenticated requests to the local
server. [Service tests](../e2e/service.spec.ts) substitute some API
responses and advance the browser clock to exercise stale, missing,
off-route and out-of-map fixes. The [map test](../e2e/map.spec.ts) checks
actual origin requests, deferred street detail, gzip and bodyless `304`
responses. No physical tracker or cellular connection was involved.

### Android 15 emulator

A separate local check used a Pixel 7 profile, Android 15 x86-64, WebView
124.0.6367.219 and a 412 × 815 CSS pixel viewport. A temporary WebView
host opened the compiled demo over loopback with precise location granted
to that origin. The host is a test fixture; Aayo ships as a website.

- Opened the Koteshwor departure board and the two-leg Sankhu → Chabahil
  → Aakashdhara trip with the 530-unit demo.
- Searched for Sankhu with the Android keyboard open, selected the stop
  by touch, reloaded in Nepali and dragged the details panel up. After
  returning to the map, **Nearest stop** selected Ratna Park from an
  emulated position without posting any telemetry.
- Registered an additional B1 vehicle and device. After **Start sharing**,
  the Android emulator supplied moving points via `geo fix` at 14 knots.
  The browser used Android location services. Two authenticated reports
  received HTTP `202`; the rider saw the vehicle at 26 km/h, next stop
  Ratna Park.
- Disconnected browser automation before pressing Android Home so it would
  not keep the page active. Four more emulated readings left the public
  timestamp unchanged. Returning to the sender showed that sharing had
  stopped and the token field was empty.

## Before a field trial

1. Confirm authorization to publish vehicle locations. Install an approved
   [operator catalogue](network.md#supply-an-operator-catalogue) and verify
   stop locations, boarding sides, fares, transfers and both directions.
2. Use [live mode behind HTTPS](deployment.md). Check readiness and the
   displayed data source. Register one [dedicated device](devices.md).
   Keep the operator account and sender credential separate.
3. With a second person observing, compare the public marker, direction
   and next stop with the vehicle at rest, in motion and after a terminal
   turn. Check a detour and recovery. Record observed arrivals and compare
   ETA errors by route, direction and time of day.
4. Stop the sender. Check that predictions disappear after 45 seconds and
   the vehicle leaves the public feed after five minutes, allowing for
   polling. Confirm **View stops** still works. Rotate the token and verify
   a fresh fix before returning the unit to service.
5. Rehearse a [restore](backup.md), check [retention](maintenance.md) and
   test with the intended phones, assistive technology and mobile networks.
