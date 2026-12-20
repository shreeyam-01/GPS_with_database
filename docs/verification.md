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
| `check` | TypeScript checks the workspace and the frontend's own project configuration. Biome checks style and lint rules. |
| [Map validator](../tools/geography/check.py) | Checks bounds, paths, landmarks, place and road labels, coverage and compressed sizes offline. [Rebuild the map](geography.md#rebuild) separately to reproduce the extract. |
| [Catalogue checker](network.md#supply-an-operator-catalogue) | Validates the bundled or supplied JSON, including IDs, coordinate order, geometry, spacing and display contrast. An operator must verify the actual service. |
| `test:unit` | Exercises route projection, arrivals, transfers, storage, roles, device changes, cleanup, backup, shutdown, client state and [map placement](../frontend/src/map/markers.test.ts). Some tests start a loopback HTTP service or child process. |
| [Reference journeys](../tools/check-journeys.ts) | Compares the fastest trip for every ordered pair of pilot stops against a separate search over the [simulator schedules](simulation.md#check-the-journeys). Uses a fixed instant and calls the fleet store directly. |
| [Live smoke test](../tools/live-smoke.ts) | Starts the compiled live server on loopback with a temporary file database, generated credentials and synthetic readings. Checks mode separation, role enforcement, authenticated HTTP ingestion, public positions, notices and persistence across a restart. Old sessions must expire. |
| [Browser journeys](../e2e) | Starts the compiled demo at `127.0.0.1:32921` with in-memory SQLite and 600 simulated units. Checks the rider map, English and Nepali search, bookmarks, accounts in separate browser contexts, operator changes, tracker and recovery from incomplete feeds. |

The [Playwright configuration](../playwright.config.ts) uses one worker and
refuses to reuse an existing listener. Keep port 32921 free. For a targeted
run use `bun run test:e2e --project=phone e2e/service.spec.ts`. Traces,
screenshots and video are off to keep test passwords and one-time device
tokens out of recordings. Avoid enabling request logging on these flows.

## Local results · 2026-12-20 UTC

Tested on Linux x86-64 with Bun `1.5.0+9749a871a`, SQLite 3.54.1, Node
24.22.0, Python 3.14.4 and Playwright 1.66.1.

- At `ab2c2ed`, frozen install, type and style checks, both builds and the
  live smoke test passed. The Bun build compiled 140 modules; Hono and Zod
  still compile some regular expressions at runtime. Rebuilding on this
  host reproduced all 79 web files and the [server binary](performance.md)
  byte for byte. Both `bun run demo` and `bun run dev` served the pilot
  catalogue, transfers, departures, road tiles and demo operator login.
- **112 tests passed**, with 30,845 assertions across 16 files. The watched
  development server restarted on an edit, exited on Ctrl+C and stopped its
  companion when either port was occupied.
- **204 browser tests passed** in 4.9 minutes, with one worker, no retries
  and 51 cases in each of the four projects below. The local run used
  preinstalled browsers and skipped Playwright's host dependency validation.
- **530 simulated units, 20,880 timed journeys and 51,746 rides.** The largest
  difference from the reference arrival was 4.67 ms at `2026-01-01T00:00:00Z`.
  Each boarding and arrival placed the assigned unit within one metre of the
  stop. Every change allowed at least four minutes. These are checks of the
  model against its own service assumptions.
- A separate in-memory check staggered reports by up to 9.8 seconds across
  an hour of simulated time. It compared 3,538,800 stop departures with the
  schedules over 360 snapshots, including 1,184 vehicle turns. Maximum
  difference: 4.86 ms. This check bypasses HTTP.
- Regenerating the two map layers and pilot network from the 1 January 2026
  Geofabrik PBF reproduced the checked-in files. The [pilot](network.md)
  has 24 lines, 145 stops and 59 interchanges. A separate one-line, 20-stop
  operator fixture also passed the checker.
- Separate migration checks backed up and restored databases created with
  schema versions 1, 2 and 3 (`0a23866`, `1655704`, `8156610`), then opened
  each with the [version 4 migration](../backend/src/database.ts).
- A [release switch and rollback](deployment.md#upgrade-and-rollback) on
  loopback used the live server with synthetic readings. After switching
  from `2e45ac3` to `ab2c2ed` on the same database, a mobile Chromium tab
  reloaded the selected vehicle with the new script and road tiles. The
  rider and operator sessions expired. Signing back in confirmed the rider
  preferences and device assignment. Restoring the online backup to a new
  file and starting `2e45ac3` recovered the original fix. The device could
  send a new report on both releases.
- With 2,000 simulated vehicles and one assigned test sender, phone search,
  dashboard sorting and paging worked during an [online backup](backup.md).
  When the test sender stopped, estimates disappeared and the dashboard
  marked it stale. All 2,000 simulated timestamps advanced. Restoring the
  snapshot with `SIM_FLEET=0` preserved the assignment and rider preferences,
  expired the old session and accepted a new report.
- A local HTTPS rehearsal used Caddy 2.11.9, a temporary certificate and
  a live process. Mobile Chromium tested operator provisioning, a secure
  session cookie, emulated telemetry, anonymous viewing, a rider's home
  stop in a second session and role checks. Readiness, gzip and ETag
  revalidation passed. All 102 access entries omitted request details
  and response headers. `caddy validate` passed; `systemd-analyze verify` passed
  on a copy of the unit pointing to the local executable. Public DNS,
  certificate renewal and startup on a production host remain untested.
- A second HTTPS check sent synthetic fixes through three registered
  devices with the simulator off. For Bhrikutimandap → Tribhuvan Airport,
  the first B4 was too early to meet B1, so the phone showed directions
  without an arrival time. A later B4 at Balkhu allowed a transfer at
  Tinkune. Both legs opened the correct vehicle, with a combined fare of
  NPR 75. Disabling that B4's device removed the estimate. The same guest
  tab recovered it after the device was enabled and sent a fresh fix.
- [Load, transfer sizes and browser timings](performance.md) are separate
  measurements. The hosted workflow has no performance thresholds.

### Interpreting browser results

The four headless projects use Chromium 161.0.8219.4, a touch-enabled
390 × 844 Chromium viewport at device scale factor 2, Firefox 162.0.1 and
WebKit 27.2. Additional Chromium checks covered 320 × 568, 640 × 360
landscape and 1440 × 900. [Automated accessibility checks](../e2e/accessibility.spec.ts)
cover selected WCAG 2.0 and 2.1 A/AA and 2.2 AA rules with axe, horizontal overflow
and focus. They cannot establish full accessibility or usability with a
screen reader.

The [mounted sender test](../e2e/tracker.spec.ts) supplies browser
geolocation events and sends real authenticated requests to the local
server. [Service tests](../e2e/service.spec.ts) substitute some API
responses and advance the browser clock to exercise stale, missing,
off-route and out-of-map fixes. They also hold back each initial API read
in turn, checking that they overlap and that a pending GPS response stays
distinct from an empty fleet. The [map test](../e2e/map.spec.ts) checks
actual origin requests, content hashes, deferred street detail, gzip and
bodyless `304` responses. It checks [buffered zooming](performance.md#map-gestures)
and recovery after a failed tile. On a short phone it checks rotation,
both terminals and all layer controls. Panning a pin behind search
removes its button from the tab order. Recentring restores it. No physical
tracker or cellular connection was involved.

The [coordinate tests](../frontend/src/map/coordinates.test.ts) round-trip
265,356 vertices and all labels. A separate Python decoder checked the
files served over HTTP. The [web startup test](../backend/test/responses.test.ts)
covers a missing index, a missing tile and a file whose content no longer
matches its name.

With a fixed snapshot, screenshots before and after coordinate encoding
(`5d12004` and `c72a48f`) matched byte for byte in all 24 comparisons:
Ratna Park, Koteshwor, Sankhu and Kirtipur at overview and street zoom in
Chromium, Firefox and WebKit. For the tile change (`a806f1f` to `ab2c2ed`),
the comparison also included Chabahil, Lamatar, Kalanki and Bhaktapur.
All 24 street zooms and 19 of 24 overviews matched exactly. Each remaining
overview differed by at most one RGB level in one or two pixels. Grouping
whole roads by tile can change stroke order. Firefox's `canvas.toDataURL()`
varied even across two identical builds, so both comparisons use screenshots
of the map region.

With the HTTP cache disabled, all **459** Chromium views requested the
expected road tiles and had visible, clickable captions. The check covered
all 145 stops in English at 390 × 844, the same stops in English and Nepali
at 320 × 480 and all 24 lines at 390 × 844. It compared the canvas bounds
with the tile index and checked each caption centre with `elementFromPoint`.

In all three browser engines, delaying a Ratna Park road tile until after
moving to Sankhu left the Sankhu map unchanged. Returning to each stop
restored the same pixels, with five distinct tiles downloaded once each.
Releasing the tile **during** a short drag also matched the case where it
arrived before the drag, including after zoom and recenter. The projected
street position and the Ratna Park marker stayed within 0.01 CSS pixels in
those samples.

### Crowded maps

On `2e45ac3`, a mobile Lighthouse run flagged five small or overlapping
targets near Ratna Park. The [crowded map regression](../e2e/service.spec.ts)
uses a fixed B1 position to reproduce that arrangement. It checks that
Bhadrakali and Tripureshwor are clickable and opens Bhadrakali after zooming.

For a broader local comparison, replay the same 530-vehicle snapshot on
both builds, adjusting timestamps to preserve fix ages. Disable motion,
wait for fonts and compare the map, routes list, B1, B2, the Sankhu →
Aakashdhara trip, `demo-0001` on B1 and Saved. Test 320 × 568, 360 × 740,
390 × 844, 412 × 823, 640 × 360, 800 × 600, 1280 × 720 and 1440 × 900.
Count axe `target-size` findings, intersecting map control rectangles
and centres that `elementFromPoint` assigns to another control.

| Across 56 settled Chromium views | `2e45ac3` | `ab2c2ed` |
| --- | ---: | ---: |
| Target-size findings | 319 | 0 |
| Overlapping pairs | 569 | 0 |
| Obstructed centres | 139 | 0 |
| Stop buttons, excluding selected pins | 798 | 571 |
| Vehicle buttons | 368 | 370 |

The trade-off is fewer simultaneous stop buttons. In 71 of 672 English
route views, only the two terminals had stop buttons at the initial zoom.
Zooming in, hiding vehicles or opening the stop list offers other ways to
select stops. The local checks covered all 24 routes at 28 sizes in English
and Nepali in Chromium, plus 14 sizes in English in Firefox and WebKit.
Both terminal names and at least one vehicle were visible in all 2,016
route views. These results apply to one fixed fleet layout after rendering
settled.

**During a GPS update**, a departing bus could still cover a newly
selectable stop. A [longer Lighthouse recording](performance.md#mobile-diagnostics)
caught this at Singha Durbar. The [browser regression](../e2e/service.spec.ts)
freezes movement at its first frame. The B1 button overlapped the stop by
1.45 CSS pixels on `0ce8b98` in all four projects. The map now checks the
whole area the button would cross and skips the animation if it is occupied.

For a separate check, replay 15 minutes of the 530-vehicle simulation
at five-second intervals. Start at `2026-12-20T18:05:00Z`, stagger reports
in 50 groups at 200 ms intervals and use the same snapshots on both builds.
Check Ratna Park at 412 × 823 and 1440 × 900, Chabahil at 390 × 844 and
S3 at 320 × 480 in Chromium, Firefox and WebKit. Compare button and caption
rectangles at 0, 100, 325 and 649 ms and after each animation. Count an
overlap when both dimensions exceed 0.1 CSS pixels.

Of **2,160 updates** (180 per view per engine), **648** had an overlap
before the change, **zero** afterward. All final positions matched.
The new build animated 11,093 movements, down from 12,189. With reduced
motion enabled, the first 16 updates on the 412 px view had no animations
in any of the three engines. A separate check in each engine paused a
moving marker at 175 ms. A new fix, resize, pan or wheel zoom cancelled
the old animation. An uninterrupted movement finished in 650 ms.

Another 60 pan and zoom views checked hit targets. Across 280 layer-menu
checks, the distance bar stayed clear, all choices fit, Shift+Tab closed
the menu on leaving it, and Escape returned focus to **Map layers**.

When the overview returned HTTP 503, the old warning crossed another
control or the map boundary in 48 of 60 English and 43 of 60 Nepali
Chromium views. With the warning beside the map credit, none of 360 views
had those problems or clipped text: 12 sizes × five pages × two languages
in Chromium, Firefox and WebKit. This check used real animation frames to
allow the `ResizeObserver` to update after a layout change.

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
- Tapped the geographic dots for Bhadrakali and Tripureshwor in the crowded
  fixture, then the Lamatar label on S3 with the full fleet. Each opened
  the correct board. In ten Android swipes from Ratna Park to the search
  bar, the old gesture handler stopped up to 66.3 CSS pixels away when
  WebView skipped the last move event. Using the release coordinates
  brought all ten swipes within 0.33 CSS pixels of the target.
- Replayed the Singha Durbar update with a second bus on the map. The gap
  above the stop button was 1.33 CSS pixels in the first frame. Paused
  the second bus's animation, tapped the stop and confirmed the new board
  opened and the view change cancelled the animation.
- At 412 × 815 and again after resizing the emulator to 320 × 499 CSS
  pixels, tapped both zoom controls and all three layer switches in English
  and Nepali. All five fit without scrolling.
- Sent four two-finger pinch gestures through the browser debugging
  protocol. The scale bar went from 500 m to 50 m and back. In 45 samples
  the street canvas covered the map and the Ratna Park marker stayed
  within 0.008 CSS pixels of its projected position. The two indexes and
  two road tiles were each requested once.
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
