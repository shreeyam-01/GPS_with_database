# Verify Aayo

[Local results](#local-results--2026-12-21-utc) ·
[GPS and recovery](#ingestion-recovery-and-private-delivery) ·
[Fleet assignments](#from-a-fixed-route-to-a-riders-phone) ·
[Following a bus](#following-a-bus-through-new-baneshwor) ·
[Phone departures](#phone-departures-and-valley-coverage) ·
[Direct rides](#finding-a-ride-without-a-route-code) ·
[Boarding](#boarding-and-transfer-names) · [Dialogs](#dismissing-a-dialog) ·
[Touch](#tapping-after-a-drag) ·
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
| [Portable smoke test](../tools/portable-smoke.ts) | Runs the executable in a new directory with a broken HTTP proxy and no external assets. Compares every web response with the build. The [browser check](../tools/portable-browser.ts) covers movement, Nagarkot, a destination-first trip to New Baneshwor, the return direction, bilingual transfer names and sender cancellation with GPS off. |

The [Playwright configuration](../playwright.config.ts) uses one worker and
refuses to reuse an existing listener. Keep port 32921 free. For a targeted
run use `bun run test:e2e --project=phone e2e/service.spec.ts`. Traces,
screenshots and video are off to keep test passwords and one-time device
tokens out of recordings. Avoid enabling request logging on these flows.

## Local results · 2026-12-21 UTC

Tested on Linux x86-64 with Bun `1.5.0+9749a871a`, SQLite 3.54.1, Node
24.22.0, Python 3.14.4 and Playwright 1.66.1. The service and web sources
were at `a7635d1`. The comparisons below identify earlier revisions separately.

- Frozen install, TypeScript, Biome, builds, live smoke and rehearsal passed.
  The server build compiled 144 modules. Hono and Zod still compile some
  regular expressions at runtime. Rebuilding here reproduced all 92 web
  files and the [server binary](performance.md) byte for byte.
- **167 tests passed** with 78,193 assertions across 22 files. Both
  `bun run demo` and `bun run dev --port 5175` served the pilot, map, transfers
  and operator login. Ports 5173 and 5174 were already in use. The watched
  server restarted after an edit. Ctrl+C, termination and an occupied
  port each stopped the companion process.
- **424 browser cases passed** in 12.6 minutes: one worker, no retries,
  106 cases per project. The local runs used preinstalled browsers and
  skipped Playwright's host dependency validation.
- The portable executable passed with Chromium on Linux. The test compared
  all 92 embedded files, checked the 530 vehicles against their assigned
  routes and verified that only the executable was in the test directory.
  The extended [browser check](../tools/portable-browser.ts) at `ef28916`
  also opened the second B12 departure from Babar Mahal at 320 × 568 and
  checked the boarding guide in the reverse direction.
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
  setting preserved all 181 files. The archive extracted into a path with
  spaces passed the workspace checks, both smoke tests and live rehearsal.
  Two portable builds there and two in the checkout produced identical
  89,271,248-byte Linux executables. Compare Windows checksums separately.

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
  cycle boundaries was 9,805 ms. Backup, restart, restored readings and
  fresh reports from all devices passed.
- A separate private HTTPS rehearsal used Caddy 2.11.9, temporary TLS
  credentials, the compiled live server and synthetic positions. After
  provisioning, 300 staggered groups reported over 60.2 s. All 530 vehicles
  moved and the oldest observed reading was 10,810 ms. The online backup
  contained all 530 fixes and an encrypted suggestion. After restart and
  again after restoration, old sessions expired, the vehicle returned
  and the enrolled browser could read the note after signing in. All
  6,081 access entries omitted request details and response headers.
- A ten-minute HTTPS run kept the server's simulator off. Each of 530
  synthetic devices sent an initial fix and 60 more at ten-second intervals.
  Across 602 public snapshots, all **32,330 distinct reports** matched
  the submitted position, speed and heading. The direction of travel
  matched the schedule. The largest difference in distance along the
  route was 2.473 mm against a 5 cm test tolerance. The oldest fix was
  10,906 ms old. The feed showed 164 terminal turns and 1,313 intermediate
  stops across all 40 routes. Each of 61 SQLite checks found one current
  fix per device.
  One more round after restart and another after restoration brought the
  total to **33,390 accepted reports**. These [local measurements](performance.md#ten-minutes-of-live-ingestion)
  check how the service handles ideal inputs. Actual GPS accuracy will vary.
  Replaying the largest difference put a moving B12 just short of Bansghari.
  The [position generator](../backend/src/simulator.ts) keeps moving readings
  at least 4 mm inside their leg before rounding so a bus cannot skip its
  wait. Checking the first and last millisecond of travel on every leg in
  both directions gave 1,668 readings. After projection and rounding all
  stayed more than 2 mm inside the leg.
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
- On the Linux portable build, one test office accepted invitations for
  five vehicles and a driver accepted a sixth. Signed-out riders in Chromium,
  Firefox and WebKit sent 25 suggestions in English and Nepali. The office
  received 23 across two pages and the driver received two. All 11 inbox
  views matched, including after deletion and reload. Both inboxes hid
  the notes after two minutes. No note text appeared in the public feed.
- A three-device transfer test used actual HTTPS requests without a browser
  clock override. For Bhrikutimandap → Tribhuvan Airport, the first B4 was
  too early to meet B1. The rider saw directions with no arrival time.
  A later B4 allowed a 522.9 s change at Tinkune. Both legs opened the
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
  observed reading was 9,839 ms. Restoring the snapshot with `SIM_FLEET=0`
  preserved the assignment and rider preferences, expired the old session
  and accepted a new report.
- A one-line operator catalogue changed B1's code and fare and reversed its
  shape and stop list. Open tabs in all three engines refreshed without
  reloading. Startup rejected a catalogue missing the assigned route.
- A separate live process received one B1 reading, then no signal for
  five minutes. In mobile Chromium the ETA disappeared after 45.23 s and
  the vehicle after 300.37 s. The stop list and operator assignment stayed
  available. The same tab showed the vehicle and ETA 4.87 s after a new fix.
  This used elapsed time, including the wait for the next poll.
- Caddy validated the [proxy configuration](../deploy/Caddyfile).
  `systemd-analyze verify` (systemd 259) accepted the [service unit](../deploy/aayo.service)
  in a temporary filesystem with the release paths from the deployment
  guide. These rehearsals used loopback. Public DNS, certificate renewal
  and startup on a production host remain untested.
- [Load, transfer sizes and browser timings](performance.md) are separate
  measurements. The hosted workflow has no performance thresholds.

### From a fixed route to a rider's phone

In six additional local runs, the compiled live server started with an
empty in-memory database. In **Routes**, check the bilingual stop order
both ways. [Register one vehicle and GPS unit](devices.md#bring-a-vehicle-online)
for each type. In **Vehicles**, use the pencil beside each vehicle to move
it through the remaining routes of that type. The previous fix should stay
visible until confirmation, then disappear until a new report arrives.
The route picker should offer only lines of the same vehicle type.

Send one authenticated synthetic fix between the first and second stops
on each route. In a separate signed-out browser, choose a direct ride
from the second stop to the penultimate stop. Open the departure and
check the marker, boarding and alighting stops, next stop and terminal.
Repeat in Chromium, Firefox and WebKit, first travelling in catalogue
order in English at 320 × 568, then in reverse in Nepali at 390 × 844.

All 40 routes passed in both directions in each engine. The operator
checks covered 5,484 bilingual stop rows and 216 route changes. All
240 reports were accepted and all 240 vehicle cards and boarding guides
matched the assigned route.

### Following a bus through New Baneshwor

Choose **Plan trip → Where to? → New Baneshwor → Babar Mahal**. On a B1
approach, check **Board at Babar Mahal** and **Get off at New Baneshwor**.
After departure the boarding instruction should clear. The next stop on
the card and the highlighted row in the stop list should agree. After
leaving New Baneshwor, both should say Shantinagar. B12 and B15 serve
Buddhanagar between the two stops and continue to Minbhawan.

At `2c1a207`, a GPS reading just past the stop could advance the card
while the forecast still allowed boarding. In a simulation, the list
could keep showing a departed bus as **Due** until the next poll. Replay
B1 in both directions, boarding or getting off at New Baneshwor, in both
languages and all three engines. At 21 km/h try readings up to and just
beyond 5 m past the stop. At rest, repeat around 30 m. For a simulated
bus, advance time through the departure during a single five-second poll
interval. The old build disagreed in 144 of 384 GPS views and 72 of 120
simulated views. All 504 observations agreed after using the same
[forecast](../packages/transit/src/arrivals.ts) and updating the screen
when boarding ends. Within the tolerance a passed stop shows zero metres.

The [browser tests](../e2e/discovery.spec.ts) also exercise the stop
board, approach count and a response prepared just before a departure
but received just after it. Additional controlled checks covered both
directions around midnight, with phone clocks nine minutes fast or slow.
They included losing the connection, several departures in one polling
interval, a delayed response and the route view. All 48 scenarios passed
across 264 observations.

To reproduce the cache case with real elapsed time, send a stationary
B1 fix at New Baneshwor to a compiled live server. Open the vehicle
about 7.3 seconds later. Have another rider fetch `/api/live` about
325 ms before the end of the 12-second wait. Both readers get the
same snapshot. At `3ee3154` the passenger's five-second poll briefly
restored the boarding instruction in both directions in Chromium,
Firefox, WebKit and Android WebView. At `a7635d1`, [the client clock](../frontend/src/clock.ts)
kept advancing in all six browser cases and both emulator cases. The
alighting stop stayed visible and the expired instruction stayed gone.

A separate drive used the extracted Linux build with simulation off.
Six devices followed B1, B12 and B15 on **Babar Mahal ↔ New Baneshwor**,
one per route and direction. Start six signed-out phone views before
the first fix. Send a report per vehicle every five seconds, following
the published geometry and stopping for 12 seconds at each intermediate
stop. Compare each batch with the public feed after the one-second cache
expires. Over 346 seconds, 414 authenticated reports matched 69 public
snapshots. Each phone read the feed 70 times. All six kept the selected
vehicle and advanced the boarding, next stop and alighting information
in order without a reload. The same drive at `2c1a207` had two disagreements
between the B1 card and stop list.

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

To check the moving fleet, leave the clock running. For each direction
at a stop, compare the first two waits with the [simulator schedule](simulation.md#check-the-journeys).
**Due** means under 35 seconds; longer waits round up to whole minutes.
Choose a departure with time to spare. Check the vehicle name, highlighted
map marker, terminal and boarding stop against the row you chose. **Back**
should reopen the same stop. Repeat in Nepali. A stop at the end of a
line should offer only the direction that leaves that terminal.

### Finding a ride without a route code

At [New Baneshwor](http://127.0.0.1:3000/?stop=new-baneshwor), choose
**Where to?**. The pilot has **39 direct destinations** from this stop.
To check the other direction, start in **Plan trip** with only the
[destination](http://127.0.0.1:3000/plan?to=new-baneshwor) set. The list
now shows where you can board. Choose a stop, check **Where to board**
and compare the next stop and the destination sign with the stop order
on that line. A bus to a farther terminal may serve your stop on the way.

For example, search **Naya Baneshwar** in **Plan trip → Where to?**, then
select **Babar Mahal**. In the pilot, B1 goes straight to New Baneshwor.
B12 and B15 call at Buddhanagar first. In all three engines, choosing a
B12 departure showed **Board at Babar Mahal** and **Get off at New
Baneshwor**. After **Back → Swap stops**, the three guides showed the
return directions: B1 and B12 towards Ratna Park, B15 towards Kalanki.

At 320 × 480, enter each of the 384 English and Nepali stop names and
137 aliases in search. Repeat for both trip fields with New Baneshwor
already set at the other end, skipping that stop's nine search terms.
Across 9,270 inputs in both languages and all three engines, the intended
stop was first, its centre was tappable and the input retained focus.
The direct ride labels and route codes matched the catalogue. In each
of the 18 flows, pressing Enter with a query in the other language opened
the expected stop or trip.

The 40 lines connect **4,130 ordered pairs** directly. Counting each
line separately gives 6,034 options. For each stop, compare **Direct**
and **All stops** against the catalogue, starting with the origin at
320 × 568 and the destination at 320 × 480. Expand each list and check
its names and line codes in English and Nepali. Across the three engines
all 4,608 lists matched, with 489,624 rows and no horizontal clipping.

For each direct connection to and from New Baneshwor, try a snapshot of
530 vehicles and an empty fleet. Across 936 trips in both languages and
the three engines, all 1,512 boarding guides showed the expected next stop
and terminal. Expanding the departures showed the expected 10,056 vehicle
rows in total. Without GPS, each line still appeared without an estimate.

The fastest option can involve a change even when a direct ride exists.
With the [first replay snapshot](#crowded-maps), set the destination to
New Baneshwor, then use **Find my nearest stop** at Sanga. In both
languages and all three engines, B9 → B1 via Suryabinayak took 57 minutes
for NPR 75. Selecting **Direct** showed B12 at 59 minutes for NPR 55.
Reloading without the 13 B12 vehicles kept the choice and the guide
towards Ratna Park via Palase, with no departure estimate. When reports
resumed, opening KTM 0265 showed both stops. **Back** returned to B12.

The [discovery tests](../e2e/discovery.spec.ts) include **Koteshwor → Tinkune**.
Four lines serve both stops in that direction. B1 and B12 show Ratna Park,
B5 shows Gongabu and B4 shows Tribhuvan Airport. Open B4. Check the time
against its departure row and look for **Get off at Tinkune**. Scroll past
the card and tap the same marker again. The card should return with both
stops. A new reading can change the departure estimate. Once the vehicle
has passed Koteshwor, only the alighting instruction should remain.

The [trip tests](../e2e/trips.spec.ts) also check a scheduled return.
Selecting the same vehicle again should keep that ride. **Track current
trip** switches to the vehicle's present direction. The desktop count
includes eligible vehicles beyond the map edge. Zoom out or use the list
to find a vehicle farther away.

In the running demo, four signed-out phone views followed **eight
scheduled returns** across Chromium, Firefox and WebKit. Each of the four
vehicle types ran once in each direction, switching languages between
runs. The sample included departures from Sankhu, Tika Bhairab and
Matatirtha. In the second run, tapping each moving marker again kept the
selected return. For all four vehicle types, the feed showed a reversal
and a 45-second terminal wait. On departure the boarding instruction
cleared, the card and stop list advanced to the first stop after the
terminal, and the rider's alighting stop stayed visible. This check used
elapsed time and the simulator's regular GPS updates.

### Boarding and transfer names

At `d2e0e15`, Chromium joined the two names around the arrow into
`ChabahilAakashdhara`. All four **Where to board** buttons on the direct
trip from Koteshwor to Tinkune had the same name. The [portable browser
check](../tools/portable-browser.ts) inspects the browser's accessibility
tree with `Accessibility.getFullAXTree`.
The [planner](../frontend/src/rider/Planner.tsx) now keeps the visual arrow
and supplies the whole phrase: `Chabahil to Aakashdhara` or
`चाबहिलदेखि आकाशधारासम्म`.

With a fixed snapshot at 320 × 568 in Chromium, check Sankhu ↔ Aakashdhara
in both languages, then repeat with an empty fleet. All eight views had
two named legs and two distinct boarding actions, even without estimates.
On the outward trip, press Enter on **Where to board · M6 · Chabahil**.
Check for **Next: Saat Tale**. Escape should return focus to the same
button. On Koteshwor → Tinkune each boarding action named the correct
route and stop.

At the same size, open **Where to board** at each of the 192 stops in
both languages. Compare the button names in the accessibility tree with
the catalogue's line code, terminal, vehicle type and next stop for each
direction. All 1,668 directions in 384 dialogs matched. On the transfer,
its boarding dialog, the four direct services and the New Baneshwor
dialog, axe reported no violations in either language.

To check [direction-specific instructions](network.md#give-riders-directions),
add the two fictional New Baneshwor entries to B1 in an exported catalogue
and start the compiled demo with `NETWORK_PATH` set to that file. Try
`SIM_FLEET=0` and `530` at 320 × 480, 390 × 844 and 640 × 360, in both
languages and all three engines. In 36 stop guides and 144 route guides,
only B1 towards Bhaktapur showed the fixed bay and its map. B1 towards
Ratna Park showed the request instructions. B12 and B15 kept their own
directions without either B1 note.

### Stop names after a font download

In WebKit, the Sankhu trip could show `आकाश…` even with room for the
whole name. The [late-font test](../e2e/service.spec.ts) holds the
Devanagari download until the pin appears. On release, the destination
overran its box by five CSS pixels at `b0a6793`. WebKit sometimes signalled
that fonts were ready before the download finished. The [map](../frontend/src/map/TransitMap.tsx)
now measures the selected names again as each requested font settles.

Across 234 views with normal and delayed downloads in the three engines,
all 414 labels fit. These covered M7, S6, New Baneshwor and the two trips
above. In 75 more checks, changing language, swapping stops, navigating
away, reversing font arrival order or losing the font download also left
the measured names within their buttons.

Comparing 12 screens per engine against `d2e0e15` with the same snapshot,
the text content agreed and 32 of 36 full-viewport screenshots matched
exactly. In two WebKit views the updated map showed the full names साँखु,
आकाशधारा, गोंगबु and काभ्रेस्थली. The other differences affected
101 pixels on S6 in Chromium and 2 pixels on the far right of the B1
map in WebKit. Every checked caption on the updated map fit and
responded to a hit at its centre.

### Dismissing a dialog

On the Sankhu trip, open **Where to board · M6 · Chabahil** and tap
outside the guide over **Routes**. The trip should stay open. Tap the
same spot again to open **Routes**. The [touch tests](../e2e/boarding.spec.ts)
also check focus and a drag across the edge of the search dialog.

At `f07b78e`, the first tap could also activate the tab underneath.
With the guide, service information and search at 390 × 844, 640 × 360
and 1440 × 900, 18 of 27 touchscreen dismissals changed pages: all nine
in Chromium and all nine in Firefox. A first fix waited for the click
but WebKit redirected two taps just below search to a result. The
[shared dialog](../frontend/src/rider/Search.tsx) now catches the click
before a result can act on it when the press and release were both on
the backdrop. Repeating the checks with touch and mouse, all 54 dismissals
kept the trip and the next deliberate action opened **Routes**.
In 21 additional checks, Escape and the close button returned focus to
the original action, as did clicking or tapping outside. Dragging across
the dialog edge in either direction with a mouse or cancelling a touch
left the dialog open.

### Tapping after a drag

At Ratna Park, drag the pin towards search, release and tap **Recenter**.
Then swipe the details handle up and tap **Show map** as soon as it settles.
Both taps should work the first time. On Android WebView 124, even a plain
button with `touch-action: none` could lose the first tap. In an input
trace at `da38a32`, Chromium started a fling after the swipe. It treated
the next tap as a request to stop it. `FilterTapSuppression` appeared on
all four missed taps and on none of the eight successful ones.

The [gesture handler](../frontend/src/map/gestures.ts) cancels native
movement once the map moves five CSS pixels or the handle moves 24. It
keeps listening on the original target even if that target disappears.
The [regression](../e2e/map.spec.ts) checks slight finger movement, a
second pointer lifting, cancellation and the next action.

At 320, 390 and 412 CSS pixels wide in Chromium, 39 touch sequences
released all three listeners, including nine where the original target
disappeared. In 27 two-finger and control cases the handle responded
only to the first finger, and the next tap worked. These included
cancellation and continuing a pan after lifting one finger.

On the Android emulator, try 32 swipes at Ratna Park. Start on the pin,
on the map beside it, or on the handle to expand or collapse the panel.
Swipe for 100, 180, 300 or 420 ms. Tap the control to restore the view
as soon as the swipe ends, allowing 235 ms for the panel transition.
Repeat with an 80 ms press. At `da38a32`, only 12 of 32 taps worked:
Chromium suppressed all 16 after panel drags, and four map taps
triggered a context menu. With the gesture and [WebView drawing
changes](performance.md#android-webview-after-a-pan), all 32 taps
worked. From the swipe's `pointerup` to the next `pointerdown`, the
measured gaps were 82–156 ms on the map and 286–338 ms on the panel.
Input traces showed no fling, suppressed tap or context menu.

Check ordinary taps too. At Ratna Park, tap the pin, expand the panel,
scroll the departure list and tap **Show map**. With finger movement
from zero to four CSS pixels, all 18 taps registered once and all six
scrolls moved the list more than 150 CSS pixels. At Sankhu, all 16 taps
after swiping up on the handle returned to the map with tracing on.
In 24 repetitions starting in Nepali, switching to English, swiping up
and tapping **Show map** kept Sankhu selected every time.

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
- At 320 × 568, 320 × 480 and 520 × 360, tap each change on Pangrebas →
  Imadol, Pauwa → Lamatar and Chunikhel (Lalitpur) → Kamalpokhari. Repeat
  with five-character route codes and longer names in a test catalogue.
  Across both languages and three engines, all 396 taps opened the correct
  connecting ride and kept both endpoints. Of those, 140 showed the line
  code and 28 used only a change icon. All 28 were in the test catalogue.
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

| Across 56 settled Chromium views | `2e45ac3` | `ab2c2ed` | `a7635d1` |
| --- | ---: | ---: | ---: |
| Target-size findings | 319 | 0 | 0 |
| Overlapping pairs | 569 | 0 | 0 |
| Obstructed centres | 139 | 0 | 0 |
| Stop buttons, excluding selected pins | 798 | 571 | 524 |
| Vehicle buttons | 368 | 370 | 381 |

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
with reduced motion. Across **9,309 map states and 30,504 animations**,
there were no obstructed centres, overlapping controls or lost selections
at those sample points. The selected marker moved in 3,136 states. The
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
In 18 Chromium touch checks at three phone sizes, a GPS update removed a
vehicle under one or two fingers. Chromium sent `lostpointercapture` to
the document. Releasing, cancelling or panning left **Recenter** and the
Ratna Park pin usable.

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

- Followed four simulated departures with the normal Android clock in
  English and Nepali. The card and stop list advanced together before
  the next poll. The page changed 17.2–21.4 ms after the estimated wait,
  measured from the first GPS response. With two separate authenticated
  B1 senders, the card kept New Baneshwor at zero metres for readings
  2.5 m past the pin at 21 km/h and 24 m past it at rest. At 48 m and
  18 km/h it cleared the alighting instruction and showed Shantinagar
  eastbound or Babar Mahal westbound.
- Opened the Koteshwor departure board and the two-leg Sankhu → Chabahil
  → Aakashdhara trip with the 530-unit demo.
- Compared Android's `uiautomator` button labels with WebView's accessibility
  tree in both languages. The two legs, their boarding actions and all six
  directions at New Baneshwor agreed. Tapping the M6 boarding action opened
  the Chabahil guide. This checks the labels exposed to Android. It does
  not test TalkBack pronunciation.
- Tapped outside the boarding guide, service information, stop search with
  the keyboard open, coverage and nearby stops, in English and Nepali.
  All ten taps activated the tab underneath at `f07b78e`. After the fix,
  one early tap left Coverage open without changing tabs. There was no
  event trace for that tap. In a repeat with event tracing, all ten taps
  closed only the dialog. Another 20 taps five CSS pixels above the bottom
  edge closed search or coverage. In all 30 cases the dialog received the
  click and the next deliberate tap opened the intended tab.
- Followed a moving bus, paused and resumed motion, searched Naya Baneshwar,
  checked the next stop in each direction and chose a destination on the map.
  Compared the four direct services from Koteshwor to Tinkune and checked
  boarding and alighting in Nepali. Selected S6 by terminal and by proximity.
- Entered **Naya Baneshwar** as the destination on the Android keyboard,
  chose Babar Mahal from the 39 direct origins and opened a B12 departure.
  The vehicle card kept both stops. After swapping stops, all three return
  guides showed the right next stop and terminal. The direct list survived
  a reload. This worked in English and Nepali with the moving demo and
  with a fixed snapshot where the selected ride crossed midnight.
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
  Nine of the 15 swipes produced no move events. All 15 finished within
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
