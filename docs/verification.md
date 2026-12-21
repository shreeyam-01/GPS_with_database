# Verify Aayo

[Local results](#local-results--2026-12-21-utc) ·
[GPS and recovery](#ingestion-recovery-and-private-delivery) ·
[Phone departures](#phone-departures-and-valley-coverage) ·
[Transfers](#finding-the-next-ride-on-the-map) ·
[Android](#android-15-emulator) · [Field trial](#before-a-field-trial)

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
bun run rehearse
bunx playwright install --with-deps chromium firefox webkit
bun run test:e2e
```

The Playwright install downloads browsers and can request administrator
access for OS packages. If the libraries are already present, omit
`--with-deps`. Run the tests as a normal user. Rebuild **both** outputs
after editing the server, shared package or website. The smoke test,
rehearsal and browser journeys use `dist/aayo` and `frontend/dist` from disk.

The [Windows x64 job](windows.md#verify-or-rebuild) extracts the source zip
that ships with the demo on Windows Server 2025, installs the same lockfile
and runs `bun run check`. It runs `bun run build:portable` twice,
compares the executables by SHA-256, runs `bun run smoke:portable --browser`
and packages the tested copy with its source, checksum, guide and notices.
The smoke test starts the demo with `--no-browser` and drives headless Edge.
Opening the executable from Explorer and checking Windows download warnings
still require a desktop test.

## What each check establishes

| Check | Evidence |
| --- | --- |
| `check` | TypeScript checks the workspace and the frontend's own project configuration. Biome checks style and lint rules. |
| [Map validator](../tools/geography/check.py) | Checks bounds, paths, landmarks, place and road labels, coverage and compressed sizes offline. [Rebuild the map](geography.md#rebuild) separately to reproduce the extract. |
| [Catalogue checker](network.md#supply-an-operator-catalogue) | Validates the bundled or supplied JSON, including IDs, coordinate order, geometry, spacing and display contrast. An operator must verify the actual service. |
| `test:unit` | Exercises route projection, arrivals, transfers, storage, roles, device changes, cleanup, backup, shutdown, client state and [map placement](../frontend/src/map/markers.test.ts). Some tests start a loopback HTTP service or child process. |
| [Reference journeys](../tools/check-journeys.ts) | Compares the fastest trip for every ordered pair of pilot stops against a separate search over the [simulator schedules](simulation.md#check-the-journeys). Uses a fixed instant and calls the fleet store directly. |
| [Live smoke test](../tools/live-smoke.ts) | Starts the compiled live server on loopback with a temporary file database, generated credentials and synthetic readings. Checks mode separation, role enforcement, authenticated HTTP ingestion, public positions, notices and persistence across a restart. Old sessions must expire. |
| [Live rehearsal](simulation.md#rehearse-the-compiled-live-server) | Registers 530 independent test devices on all 40 routes, sends reports over HTTP for six cycles and tests an online backup, restart and restore. The server's simulator is off. |
| [Browser journeys](../e2e) | Starts the compiled demo at `127.0.0.1:32921` with in-memory SQLite and 600 simulated units. Exercises the map, boarding and transfers, nearby stops, account sync, the operator, sender pairing, encrypted suggestions and recovery from incomplete feeds. |
| [Portable smoke test](../tools/portable-smoke.ts) | Runs the executable in a new directory with a broken HTTP proxy and no external assets. Compares every web response with the build, checks movement and follows the [Windows walkthrough](../tools/portable-browser.ts) through a direct ride, Nagarkot and sender cancellation with GPS off. |

The [Playwright configuration](../playwright.config.ts) uses one worker and
refuses to reuse an existing listener. Keep port 32921 free. For a targeted
run use `bun run test:e2e --project=phone e2e/service.spec.ts`. Traces,
screenshots and video are off to keep test passwords and one-time device
tokens out of recordings. Avoid enabling request logging on these flows.

## Local results · 2026-12-21 UTC

Tested on Linux x86-64 with Bun `1.5.0+9749a871a`, SQLite 3.54.1, Node
24.22.0, Python 3.14.4 and Playwright 1.66.1. The service and web sources
were at `d2e0e15`. The comparisons below identify earlier revisions separately.

- Frozen install, TypeScript, Biome, builds, live smoke and rehearsal passed.
  The server build compiled 144 modules. Hono and Zod still compile some
  regular expressions at runtime. Rebuilding here reproduced all 92 web
  files and the [server binary](performance.md) byte for byte.
- **165 tests passed** with 78,183 assertions across 21 files. Both
  `bun run demo` and `bun run dev --port 5174` served the pilot, map, transfers and
  operator login. A separate app kept port 5173 throughout. The watched
  server restarted after an edit. Ctrl+C, termination and an occupied
  port each stopped the companion process.
- **384 browser cases passed** in 10.7 minutes: one worker, no retries,
  96 cases per project. The local runs used preinstalled browsers and
  skipped Playwright's host dependency validation.
- The portable executable passed with Chromium on Linux. The test compared
  all 92 embedded files, checked the 530 vehicles against their assigned
  routes and verified that only the executable was in the test directory.
  Two earlier builds had different checksums even with identical web file
  contents. Changing only the modification time of `index.html` reproduced
  the difference; restoring it gave the original checksum. The build now
  [sets consistent timestamps](../tools/portable-assets.ts) on the generated
  assets before Bun embeds them.
- A fresh source zip exposed a second difference: without a Git checkout,
  Tailwind scanned installed dependencies and the previous build. The
  [source list](../frontend/src/index.css) now limits it to the app and HTML
  entry point. With Git's `core.autocrlf=true`, the original archive also
  failed 142 Biome checks. [Git attributes](../.gitattributes) keep text
  files at LF on both systems. Repeating the test on Linux with that Git
  setting preserved all 179 files. The archive extracted into a path with
  spaces passed the workspace checks, both smoke tests and live rehearsal.
  Two portable builds there and two in the checkout produced identical
  89,267,152-byte Linux executables. Compare Windows checksums separately.

### Check the simulation against its schedule

At `2026-01-01T00:00:00Z`, the 530-vehicle run covered **36,672 ordered
stop pairs, 92,817 rides, 6,034 direct route options and 80,074 individual
departures**. The largest final arrival difference was 7.43 ms. Boarding
and arrival positions were within one metre of the stops. Each transfer
allowed at least four minutes. These figures measure internal consistency;
they provide no estimate of timekeeping in traffic.

An extra in-memory replay staggered 190,800 reports by up to 9.8 seconds
over an hour of simulated time. Rounding close to a stop had caused some
moving samples to skip the next wait. After the [boundary fix](../backend/test/simulator.test.ts),
all 3,987,360 departure predictions across 360 snapshots and 998 turns
matched the schedules within 7.26 ms. On 7,267 rides from 2,880 sampled
trips, the largest position difference was under 4.3 cm. This replay
bypasses HTTP.

Rebuilding both [map layers](geography.md#rebuild) and the [pilot](network.md)
from the 1 January 2026 Geofabrik extract reproduced the three checked-in
files byte for byte. The pilot has 40 lines, 192 stop areas, 42 distinct
terminals and 113 interchanges. A mapped transport node lies within 100 m
of 172 stop areas. That does not establish the correct side of the road,
operator authorisation or present service.

### Ingestion, recovery and private delivery

- `bun run rehearse` accepted **4,770 reports** from 530 separately
  registered senders. All 530 moved. The oldest reading at the six
  cycle boundaries was 9,803 ms. Backup, restart, restored readings and
  fresh reports from all devices passed.
- A separate private HTTPS rehearsal used Caddy 2.11.9, temporary TLS
  credentials, the compiled live server and synthetic positions. After
  provisioning, 300 staggered groups reported over 60.2 s. All 530 vehicles
  moved and the oldest observed reading was 10,807 ms. The online backup
  contained all 530 fixes and an encrypted suggestion. After restart and
  again after restoration, old sessions expired, the vehicle returned
  and the enrolled browser could read the note after signing in. All
  6,082 access entries omitted request details and response headers.
- In separate HTTPS checks, mobile Chromium verified operator provisioning,
  a secure session cookie, emulated phone GPS, anonymous viewing, a rider's
  home stop in a second session and role checks. The sender QR decoded to
  the public `/tracker` URL at four widths. The passenger QR identified
  the correct test box and vehicle at all four widths and on single-page
  A4, Letter and A5 PDFs. The PDF renderer warned about Type 3 glyph
  bounds; all three pages passed the content and QR checks. Check a
  physical sign at the intended size and scan distance before posting it.
- The [suggestion tests](../e2e/suggestions.spec.ts) use separate operator,
  passenger, driver and office browsers. They cover opt-in, delivery without
  account cookies, a lost acknowledgement, duplicate prevention, recipient
  changes, missing key storage, automatic hiding and deletion. Only the
  enrolled browser can open previous messages. See the [trust and recovery
  limits](suggestions.md#what-is-private).
- A three-device transfer test used actual HTTPS requests without a browser
  clock override. For Bhrikutimandap → Tribhuvan Airport, the first B4 was
  too early to meet B1. The rider saw directions with no arrival time.
  A later B4 allowed a 522.7 s change at Tinkune. Both legs opened the
  right vehicles, with a combined fare of NPR 75. Disabling B4's sender
  removed the estimate. Enabling it and sending a fresh fix restored the
  estimate in the same anonymous tab.
- Migrated and restored ten databases: both modes at schema versions 1–5.
  Each retained its fleet assignment through the [v6 migration](../backend/src/database.ts).
  A [release switch](deployment.md#upgrade-and-rollback) from the archived
  `387755d` service (v4) retained the rider settings and bus type, refused
  a move to a microbus line and accepted a new reading. Starting the old
  service on a restored pre-upgrade backup recovered the original fix.
- In a separate live-mode upgrade, the old executable exported its 24-route
  pilot. With that file as `NETWORK_PATH`, v6 recorded the correct vehicle
  type for one assignment on every old route. Switching to the 40-route
  pilot kept all 24 assignments and the last B1 position. The original B1
  sender could still report.
- With 2,000 simulated vehicles and one assigned test sender, phone search,
  dashboard sorting and paging worked during an [online backup](backup.md).
  When the test sender stopped, estimates disappeared and the dashboard
  marked it stale. All 2,000 simulated timestamps advanced; the oldest
  observed reading was 9,834 ms. Restoring the snapshot with `SIM_FLEET=0`
  preserved the assignment and rider preferences, expired the old session
  and accepted a new report.
- A one-line operator catalogue changed B1's code and fare and reversed its
  shape and stop list. Open tabs in all three engines refreshed without
  reloading. Startup rejected a catalogue missing the assigned route.
- A separate live process received one B1 reading, then no signal for
  five minutes. In mobile Chromium the ETA disappeared after 45.20 s and
  the vehicle after 300.31 s. The stop list and operator assignment stayed
  available. The same tab showed the vehicle and ETA 5.36 s after a new fix.
  This used elapsed time, including the wait for the next poll.
- Caddy validated the [proxy configuration](../deploy/Caddyfile).
  `systemd-analyze verify` (systemd 259) accepted the [service unit](../deploy/aayo.service)
  in a temporary filesystem with the release paths from the deployment
  guide. These rehearsals used loopback. Public DNS, certificate renewal
  and startup on a production host remain untested.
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
265,356 vertices and all labels. A separate Python decoder matched all
vertices, 1,997 labels and 60 tile bounds to the original map downloads.
For all 92 web files it checked body bytes with and without gzip, MIME
types, caching and empty `304` bodies. The [web startup test](../backend/test/responses.test.ts)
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

Restricting the Tailwind source list removed four unused margin rules.
Across 12 English or Nepali screens in each engine, all visible text and
35 of 36 full screenshots matched `3dacd26`. The remaining comparison
had five pixels differing by at most two RGB levels on the Tinkune label.

With the HTTP cache disabled, all **616** Chromium views requested the
expected road tiles and had visible, clickable captions. The check covered
all 192 stops in English at 390 × 844, the same stops in English and Nepali
at 320 × 480 and all 40 lines at 390 × 844. It compared the canvas bounds
with the tile index and checked each caption centre with `elementFromPoint`.

In all three engines, with a fixed snapshot and clock, delaying a Ratna
Park road tile until after moving to Sankhu left the Sankhu map unchanged.
Returning to each stop restored the same pixels, with five distinct tiles
downloaded once each. With the clock running, a bus moved by a pixel during
the comparison. The road layer matched.

### Phone departures and Valley coverage

An extra layout check used a fixed 530-unit snapshot. Set
browser geolocation to each stop and use **Nearest stop**. Wait for fonts
and compare the first departure with the visible panel, without scrolling.
Repeat at 320 × 568, 375 × 610, 320 × 611, 320 × 640, 390 × 700 and
390 × 844 in English and Nepali in Chromium, Firefox and WebKit.

All **6,912 boards** fit the selected title and first departure. The check
also measured each row as if it were first, since order changes with GPS.
Across 30,024 measurements the smallest gap under the details was 18.3 CSS
pixels. Short phones use a native vehicle type selector. A regression
test covers the [longest stop name](../e2e/rider.spec.ts).

For [direct trips](../e2e/discovery.spec.ts), open **Koteshwor → Tinkune**.
Four lines serve both stops in that direction. B1 and B12 show Ratna Park,
B5 shows Gongabu and B4 shows Tribhuvan Airport. Open B4. Check the time
against its departure row and look for **Get off at Tinkune**. Scroll past
the card and tap the same marker again. The card should return with both
stops. A new reading can change the departure estimate. Once the vehicle
has passed Koteshwor, only the alighting instruction should remain.

The [trip tests](../e2e/trips.spec.ts) also check a scheduled return.
Selecting the same vehicle again should keep that ride. **Track current
trip** switches to the vehicle's present direction.

### Finding the next ride on the map

Open [Sankhu → Aakashdhara](http://127.0.0.1:3000/plan?from=sankhu&to=aakashdhara)
and tap **Chabahil**. This used to make Chabahil the destination. Now the
card shows M6, **Board at Chabahil** and **Get off at Aakashdhara**. Tap
**Back**, swap the stops and try in Nepali. This time the connection is
B8 to साँखु. Zoom in once to see intermediate stops. Tapping an ordinary
stop still changes the destination.

In the [standalone demo](windows.md#watch-a-bus), select **Routes →
Coverage → West → Pipalmod**, then **Where to? → All stops → Banepa
Tindobato**. Open each change, go **Back** and repeat in the reverse
direction. On a phone, use **Show map** if the list fills the screen.
At 320 × 568, 390 × 844 and 1440 × 900 in all three engines, these
18 trips showed 36 changes. Each opened a vehicle with the correct
boarding and alighting stops. Back kept the original trip endpoints.
The recommended connection can change with the positions of the vehicles.

For a repeatable test, use a fixed GPS snapshot and wait for the fonts to
load. Compare the change names in the planner with the accessible names
on the map. Check that the centre of each label reaches its own button.
The [browser tests](../e2e/discovery.spec.ts) also try an empty feed: the
change should open the connecting route without inventing a boarding time.

- Across 948 rendered views in English and Nepali in the three engines,
  all 2,004 changes had a button. The sample included eight trips at 12
  sizes, eight with close stops at four sizes and ten difficult trips at
  three sizes. Of the last 468 changes, an earlier layout had room for
  424 buttons. Now 408 show a full name and 60 show the next line code.
  The planner and accessible name keep the full name in both cases.
- On 60 more views, the first zoom revealed other selectable stops. Choosing
  one kept the starting point. The [phone test](../e2e/map.spec.ts) uses
  Thali on the way from Sankhu.
- A separate placement model used the measured text widths and controls
  from each engine. It tried 6,034 direct route options at 16 sizes and
  37,640 transfer options at 12 sizes, in both languages. All 579,264
  direct layouts and 2,710,080 transfer layouts retained both endpoint
  targets. Every modelled change had a target. Some endpoint names still
  needed an ellipsis or covered part of a nearby ring. These calculations
  cover one fleet snapshot and omit motion; they are separate from the
  browser checks.

### Rider preferences and nearby alternatives

All 60 vehicle card layouts at ten sizes in two languages and three engines
kept boarding and alighting in view. The signed-in header fit at 19 widths
in each language and engine. The [accessibility test](../e2e/accessibility.spec.ts)
checks that the visible brand, language and username are part of the names
available to voice control. In 12 signed-in loads with Nagarkot as the
home stop, the first board was नगरकोट every time. Each load made one
initial session, network and GPS request. None fetched Ratna Park streets.

The [nearby checks](../e2e/nearby.spec.ts) include a location east of
Sankhu. Pauwa is closest, while Nagarkot, 2.9 km away in a straight line,
has a direct minibus to Suryabinayak. Check the warning about walking
access, choose Nagarkot and confirm S6. Denying a new location request
must clear the old distances. The [coverage tests](../e2e/coverage.spec.ts)
also use a replacement catalogue to check that the list of terminals
comes from the active service.

Additional checks covered 330 route and terminal views at five sizes
and 336 nearby-stop views at eight sizes in the three engines and both
languages. They included a search outside the pilot, a position with
1,200 m uncertainty and a change from the closest stop to a farther one.
The checked labels fit and hit testing reached the visible controls at their centres.
The nearby-stop checks saw only same-origin reads. Neither test position
appeared in the requests.

### Crowded maps

On `2e45ac3`, a mobile Lighthouse run flagged five small or overlapping
targets near Ratna Park. The [crowded map regression](../e2e/service.spec.ts)
uses a fixed B1 position to reproduce that arrangement. It checks that
Bhadrakali and Tripureshwor are clickable and opens Bhadrakali after zooming.

For a broader local comparison, replay a 530-vehicle snapshot, adjusting
timestamps to preserve fix ages. Disable motion,
wait for fonts and compare the map, routes list, B1, B2, the Sankhu →
Aakashdhara trip, `demo-0001` on B1 and Saved. Test 320 × 568, 360 × 740,
390 × 844, 412 × 823, 640 × 360, 800 × 600, 1280 × 720 and 1440 × 900.
Count axe `target-size` findings, intersecting map control rectangles
and centres that `elementFromPoint` assigns to another control.

The first two builds below used the same 24-route snapshot. The last
column repeats the checks with the expanded fleet on 40 routes.

| Across 56 settled Chromium views | `2e45ac3` | `ab2c2ed` | `d2e0e15` |
| --- | ---: | ---: | ---: |
| Target-size findings | 319 | 0 | 0 |
| Overlapping pairs | 569 | 0 | 0 |
| Obstructed centres | 139 | 0 | 0 |
| Stop buttons, excluding selected pins | 798 | 571 | 524 |
| Vehicle buttons | 368 | 370 | 380 |

The transfer overview now gives priority to the change at Chabahil. Intermediate
stops appear after zooming. In 126 of 1,120 English Chromium route views,
only the two terminals had stop buttons at the initial zoom.
Zooming in, hiding vehicles or opening the stop list offers other ways to
select stops. The local checks covered all 40 routes at 28 sizes in English
and Nepali in Chromium, plus 14 sizes in English in Firefox and WebKit.
Both terminal names and at least one vehicle were visible in all 3,360
route views. These results apply to one fixed fleet layout after rendering
settled.

A [longer Lighthouse recording](performance.md#mobile-diagnostics)
at `0ce8b98` caught a departing B1 covering Singha Durbar between updates.
The map now [reserves the path of each moving button](../frontend/src/map/markers.ts)
before placing nearby stops. Test [motion and pause](../e2e/motion.spec.ts)
as well as the [first frame of a GPS update](../e2e/service.spec.ts).

The expanded pilot replay starts at `2026-12-20T18:05:00Z`. Generate 181
snapshots at five-second intervals, staggering reports in 50 groups 200 ms
apart. In each engine open the following 17 views:

- Ratna Park at 390 × 844 and 1440 × 900, Chabahil at 412 × 823 and
  New Baneshwor at 320 × 568.
- S3 at 320 × 480, B19 and the Shivapuri Park → Lele trip at 390 × 844.
- New Baneshwor → Koteshwor at 320 × 568, Tinkune → Koteshwor, Maitighar
  → Ratna Park and Sankhu → Aakashdhara at 390 × 844. Use **Direct** for
  the first three and the recommended transfer for the fourth.
- Vehicles `demo-0001` at 320 × 568 and 1440 × 900, `demo-0002` and
  `demo-0025` at 390 × 844, `demo-0033` at 320 × 568 and `demo-0036`
  at 412 × 915.

Check button centres and rectangles at 0, 100, 750, 1,700, 2,500, 3,750 and
4,999 ms of each animation. Count an overlap above 0.1 CSS pixels in both
dimensions. Repeat the first 26 snapshots of `demo-0001` at 390 × 844
with reduced motion. Across **9,309 map states and 30,400 animations**,
there were no obstructed centres, overlapping controls or lost selections
at those sample points. The selected marker moved in 3,141 states. The
reduced-motion views had no animations.

An independent check of marker eligibility used the stop order and departure
board. For each change it checked the previous ride's arrival plus 240
seconds, then used the candidate vehicle's own forecast to check the next
connection. It checked every returned itinerary for every stop pair in
the first snapshot, then six trips in all 181 snapshots. Across
42,856 itineraries, the 62,192 eligible vehicles matched the map input;
6,522 itineraries had none. A timed ride can require a future turnaround.
On the actual maps, the Shivapuri Park → Lele trip had no approaching
vehicle in 173 frames per engine and Sankhu → Aakashdhara in 163. All
1,008 empty views agreed with the check. Every displayed journey marker
was eligible. At crowded zoom levels, the list offers more departures.

At `e4ed4d3` the planner allowed four minutes to change but some alternative
vehicles on the map would arrive too late. Across all stop pairs at 0, 200
and 600 seconds of the replay, this affected 72,723 of 113,404 transfer
options. After [checking both adjacent rides](../frontend/src/rider/approaches.ts),
all 124,323 candidate markers met the applicable timing limits. In a
separate [browser test](../e2e/discovery.spec.ts) a second B1 on
New Baneshwor → Tribhuvan Airport left only 186 seconds to catch B4 at
Tinkune. Changing its speed estimate brought the margin to 291 seconds.
The approaching count changed from two to three, then back to two when
the speed dropped. Both languages agreed at phone and desktop sizes.

Another 60 pan and zoom views checked hit targets. Across 280 layer-menu
checks, the distance bar stayed clear, all choices fit, Shift+Tab closed
the menu on leaving it, and Escape returned focus to **Map layers**.

In 36 Chromium touch sequences, two fingers moved from 56 to 112 CSS
pixels apart on the Ratna Park, direct and transfer maps at four phone
sizes. The map scale doubled while the page scale stayed at 1. Both
lifting the fingers and cancelling the gesture left **Map layers** and
**Recenter** available on the next tap.

A [GPS refresh test](../e2e/service.spec.ts) removes a vehicle while someone
is pressing its marker. Release over the search field and move back into
the map. At `d7ca9b7` the map followed the pointer another 102 CSS pixels
in all four projects. The map now drops that pointer on release, even when
its button has gone. The next tap should open the Ratna Park board.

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
- Followed a moving bus, paused and resumed motion, searched Naya Baneshwar,
  checked the next stop in each direction and chose a destination on the map.
  Compared the four direct services from Koteshwor to Tinkune and checked
  boarding and alighting in Nepali. Selected S6 by terminal and by proximity.
- With a fixed feed, the recommended vehicle was on B1. Tapping an
  approaching B4 on the same trip showed the boarding time from its row
  and **Get off at Tinkune**. A second tap while it moved restored the
  card. Back returned to **Direct**. Two transfer cases showed one and
  zero eligible vehicles, respectively. Tapping Chabahil opened M6 in
  English and Nepali. Back kept both trip endpoints.
- At 320 × 568 the first departure and full stop name remained visible when
  changing languages. Both native vehicle menus, panel expansion and
  collapse worked after the Android activity was recreated.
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
- A faster swipe could skip **every** move event. At `d7ca9b7` an 85 ms
  swipe opened search, and a quick downward drag on the panel could select
  a departure. WebView still delivered the end of the touch to the original
  button after it disappeared. [Cancelling the tap there](../frontend/src/map/gestures.ts)
  prevented unintended actions in 15 more map swipes and 11 panel drags.
  Eight of the 15 swipes produced no move events. All 15 finished within
  0.33 CSS pixels of the target. Enter collapsed the panel after all seven
  upward drags. The [browser regressions](../e2e/map.spec.ts) replay that
  event order and check the next intentional click and Enter press.
- At 412 × 815 and again after resizing the emulator to 320 × 499 CSS
  pixels, tapped both zoom controls and all three layer switches in English
  and Nepali. All five fit without scrolling.
- Registered an additional B1 vehicle and paired the Android sender using
  the operator's single-use code. After **Start sharing**,
  the Android emulator supplied moving points via `geo fix` at 14 knots.
  The browser used Android location services. Two authenticated reports
  received HTTP `202`; the rider saw the vehicle at 26 km/h, next stop
  Ratna Park.
- Disconnected browser automation before pressing Android Home so it would
  not keep the page active. Four more emulated readings left the public
  timestamp unchanged. Returning to the sender showed that sharing had
  stopped. The server confirmed revocation of the temporary key.
- Sent an anonymous encrypted suggestion in Nepali to a test company and
  received another from a desktop passenger as a test driver. The driver
  could read it after reloading; Home hid it. Reopened and deleted it.
- Used the [Android USB forwarding protocol](windows.md#try-the-demo-on-android-over-usb)
  with a fresh standalone Linux build. The emulator listened only on
  `127.0.0.1` at the demo's chosen port. Checked movement and Nagarkot in
  both languages, paired a new test bus and cancelled with GPS off. The
  Android listener disappeared after disconnecting. This exercised the
  protocol through DevTools, without a physical cable or Windows driver.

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
