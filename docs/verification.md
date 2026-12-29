# Verify Aayo

## Run the release checks

From a trusted checkout on Linux, use Bun 1.5.0 and Node.js 24 LTS.
Start in the repository root with no live credentials or
operator data in the environment. The tests create their own loopback
services, temporary credentials and databases.

```sh
bun install --frozen-lockfile
bun run verify
```

`verify` runs the [Linux service checks](../.github/workflows/verify.yml)
in order and stops at the first failure. It checks types, lint, formatting, AOT compatibility, map
data, the network and all published charts. It then runs the workspace
tests and both timetable comparisons, builds the service, worker and static
preview, and checks live ingestion, backup, recovery and concurrent reads.
It leaves the builds in place without starting a permanent service.

`bun run check` uses `bun check --no-script` so the native checker runs even
though the project has a `check` script. Run `bun run format` to apply lint
fixes and formatting. Keep the generated catalogue and map inputs unchanged;
the [Bun configuration](../bunfig.toml) excludes them from formatting.
The only Python workflows are optional: [regenerating OpenStreetMap data](geography.md#rebuild)
and [checking gRPC with an independent implementation](deployment.md#enable-grpc-for-trackers).

To exercise the built sites, install the [Playwright browsers](https://playwright.dev/docs/browsers)
once per Playwright version. `--with-deps` may require administrator access
for OS packages. Omit it if those libraries are already installed.

```sh
bunx playwright install --with-deps chromium firefox webkit
bun run test:e2e
bun run test:pages
```

The first suite runs Chromium, phone emulation, Firefox and WebKit. The
second opens the static `/aayo/` site and tests offline trips. Windows has
a [separate build and Edge check](windows.md#verify-or-rebuild). The
[hardware proxy checks](#what-each-check-establishes) and [capacity trials](performance.md#repeat-the-measurements)
need extra tools and run separately.

[What each check establishes](#what-each-check-establishes) ·
[Recorded results](#bun-tooling--29-december-2026) ·
[Before a field trial](#before-a-field-trial)

### Checking a moving vehicle

The [standalone demo test](../tools/portable-browser.ts) follows the same
vehicle ID until its marker moves more than three pixels. A 25-second
check once timed out. Replaying the [simulated radio gaps](../backend/src/road-service.ts)
at ten start times around that run chose `demo-0087` each time. Its first
report after startup arrived about 33 seconds later. The test now allows
70 seconds for a possible 50-second gap, the next report and a rider poll.
The [motion tests](../e2e/motion.spec.ts) separately check animation,
pause, reduced motion and withdrawals with controlled data.

## Bun tooling · 29 December 2026

We ran `bun run check` three times per checkout after frozen installs on
Linux x64 with Bun 1.5.0, in the order old/new/new/old/old/new. Each
command had its own systemd user service with four CPU equivalents, 8 GiB
of RAM and swap disabled. Times include service startup. The old checkout
was `ebe627f` with TypeScript 7.1.2 and Biome 2.6.11. These numbers cover
type checking, lint and formatting. The separate AOT check is additional.

| Check | Wall time, ms | CPU time, seconds | Peak group memory, MiB |
| --- | --- | --- | --- |
| Previous | 945, 890, 888 | 2.849, 2.663, 2.675 | 378.0, 402.4, 380.2 |
| Bun | 740, 651, 626 | 1.963, 1.907, 1.959 | 206.8, 221.2, 223.3 |

Median wall time fell from 890 to 651 ms and median peak memory from
380 to 221 MiB. The lint checks exposed four unawaited configuration
assertions and async callbacks that could lose a rejection. Tests now
cover malformed offline manifests, incomplete phone assignments, walking
graph integrity, bandwidth estimates and missing benchmark measurements.

Regenerating the [map and walking graph](geography.md#rebuild) and
[routes](network.md) from the pinned Nepal PBF reproduced all four files
byte for byte. The Bun tools reproduced the 119 commands in 16 series
and all 28 SVGs. [New measurements](performance.md#bun-toolchain-recheck)
are separate from those historical charts. The static preview now asks
the OS for a loopback port after the previous fixed port was unavailable.

In Firefox the first departure could put **Track** where the rider was
about to tap **Save trip**. The [browser test](../e2e/service.spec.ts)
holds the first report, records the save button's center and taps there
after the report arrives. With space reserved for the departure row it
passed in Chromium, phone emulation, Firefox and WebKit. After closing
the local static server and relaunching each browser with its saved
profile offline, both README journeys reopened with the map and fares.

A walking tile on the public site briefly returned HTTP 503. A
[browser test](../e2e/offline.spec.ts) now makes one tile unavailable
and checks that a single retry can finish the download without sending
cookies, authorization or a referrer. A persistent 503, a 404 or a
`Retry-After` response leaves no partial package. An upgrade rehearsal
also kept the last complete map usable when a tile stayed unavailable.

## One proxy for both sites · 27 December 2026

The [nginx comparison](benchmarks/nginx.md) uses the application from
[`631371c`](https://github.com/shreeyam-01/GPS_with_database/commit/631371c16b40a5625a3e808bb72b626d8e3c5536).
The [six jobs for that application](https://github.com/shreeyam-01/GPS_with_database/actions/runs/52075889956)
included 748 browser cases, two static checks and the Windows demo.
The new proxy configuration has separate [local checks](#what-each-check-establishes).
The benchmark launcher rejected seven invalid flag and pool combinations
and four invalid shared-timer profiles before reserving resources. The
series checker accepted all eight original nginx-only trial reports and
rejected 80 altered versions. The final chart checks rejected 100
altered trial rows and 15 invalid socket tables. An earlier check
also rejected eight mismatched pairs. The `sustained` series processed six
actual reports in order and stopped on each of seven altered reports,
including a connection count of 65 instead of 64. All 28 SVGs rendered
in Chromium, Firefox and WebKit with no text or bar overlaps. The
[data check](../tools/benchmarks/charts.ts) reproduced them from the
164 timed trials, separate socket table and historical measurements.

All six combinations of JSON or gRPC with Caddy, split proxies or nginx
alone passed the [loopback rehearsal](../tools/mtls-smoke.ts). We also
ran the nginx gRPC case without Caddy on `PATH`. A generated client kept
the same stream through a rider certificate change and rollback, received
a new committed fix, then lost access when the paired phone took over.
Missing and untrusted certificates, missing and incorrect tokens, wrong
methods and oversized requests were refused.
In a separate nginx-only check, the stream expired after 45.078 seconds
without a report. The tracker reconnected and its next committed
timestamp appeared on the rider feed.

In Chromium at 390 px, a new fix on the hardware listener changed a
vehicle's speed from 23 to 29 km/h on the HTTP/2 rider site. Anonymous
fleet administration returned 401. The browser downloaded the map and
routes, excluded live and session responses from storage, opened a saved
route URL in a new offline tab, reloaded it and checked fares and Nepali
navigation. An authenticated desktop session opened the fleet overview.

## Rider HTTPS and live frames · 27 December 2026

[All six jobs on `6eac04d`](https://github.com/shreeyam-01/GPS_with_database/actions/runs/52055041227)
passed: 235 workspace tests, 187 cases in each of four browser projects,
two static preview checks, both journey sweeps and the 530-device recovery
test. The two Windows builds had identical SHA-256 hashes and the packaged
demo passed the Edge walkthrough.

The [iteration report](benchmarks/iterations.md) includes the three TLS
paths, dropped slots, feed checks and repeat commands. The local build
passed 235 tests with 93,577 assertions, both schedule sweeps (43,472 pilot and 43,890 practice
journeys), TypeScript, Biome, geography and the bundled catalogue check.
Two 167-entry offline manifests matched their files. The static preview
passed at 390 and 1280 pixels under `/aayo/`. The four browser
projects exercised a name-only update while search was open. The
[proxy smoke test](../tools/mtls-smoke.ts) passed with both Caddy and
nginx on the rider site, including the compiled GPS worker and the
generated Python gRPC client. Certificates here are disposable.

On the [published preview](https://shreyam1008.github.io/aayo/), all
202 served files matched the build. A Chromium check timed out waiting
for the first B21 marker to move a full pixel in 18 seconds. At this zoom,
a vehicle can travel tens of metres between updates and still move less
than a pixel. A second check tracked vehicle IDs, capture times, route
distance and screen coordinates together. At 390 px, two vehicles moved
33 and 50 metres in ten seconds (0.42 and 0.56 px). At 1280 px, three
visible vehicles advanced. Both sizes passed English and Nepali navigation,
all 169 offline downloads including the manifest and catalogue, a saved
trip in a new offline tab and the fare table. These are simulated positions.

The separate worker load test delivered 4,500 reads and all 307 devices
advanced. The 530-device rehearsal accepted 4,770 reports, verified the
online backup and recovered all final positions and senders after restart
and restore. The Linux portable demo passed the Chromium walkthrough
with 196 embedded files, including Nepali trip planning and pairing.

Run `bun run capacity:replay --refresh` for 155 comparisons with the
ordered SQL query and `bun run capacity:replay --receivers` for missed,
inaccurate, stale, duplicate and jumping fixes. Charts can be regenerated
from the reviewed table with `bun tools/benchmarks/charts.ts`.
The [series runner](benchmarks/iterations.md#how-to-read-the-evidence)
checks the requested workload, limits, expected counts, guest responses,
SQLite audit and, when enabled, the cache and connection counters.
The launcher rejected 61 invalid argument combinations and six invalid
pool selections before starting the trial. The driver checks also rejected
45 deliberately altered workload reports and 12 incorrect cache counters
or byte totals. The [bandwidth calculator](../tools/benchmarks/bandwidth.ts)
was checked at 2,640 combinations including no arrivals and links too
small even with a perfect cache. All 27 charts rendered in Chromium, Firefox and WebKit.
`bun tools/benchmarks/charts.ts --check` compares the figures with
the published data without running a load test. The [115 timed trials](benchmarks/iterations.md#how-to-read-the-evidence)
include all nine runs that missed scheduled work after warmup.

## GPS sender comparison · 27 December 2026

[All six checks on `e059a9b`](https://github.com/shreeyam-01/GPS_with_database/actions/runs/51969240283)
passed, including 231 tests, 748 browser cases, two static previews and
the Windows Edge walkthrough. The following [sender and reconnect tests](capacity.md#bun-and-go-gps-senders)
ran separately on Linux with that release.

To check the actual [compiled worker](../backend/src/gps-worker.ts),
run one process with JSON and one with `GPS_TRANSPORT=grpc` through
the same temporary mTLS site. Give each ten moving devices and its own
relay with 40 ms delay each way. After startup, drop all replies from
7 to 17 seconds, then drop uploads from 27 to 37 seconds. Close the
affected connections at the end of each outage and once more at 47
seconds. Leave both workers running throughout.

Both workers logged **20 failed reports each**. SQLite showed why a
missing reply is ambiguous: all ten positions per worker advanced when
replies were lost, and none advanced while uploads were blocked. All
20 positions advanced in the next cycle after each interruption and
after the final disconnect. `quick_check` passed at every observation.
The worker sends a fresh reading on its next tick. The separate
[retry experiment](capacity.md#bun-and-go-gps-senders) covers clients
that [retry the original capture](devices.md#when-the-connection-drops).

## Local checks · 26 December 2026

On Linux x64 with Bun 1.5.0, TypeScript, Biome, both catalogue checks and
the offline geography checks passed. With the gRPC changes, the unit and
integration suite passed **231 tests with 93,480 assertions** across
30 files. The compiled live smoke test covered mode separation,
operator setup, saved preferences,
telemetry, restart and pairing.

Before adding the optional GPS listener, **740 browser cases** passed: 185 each in
Chromium, emulated phone Chromium, Firefox and WebKit. Each project
used its own local demo server. Two projects ran at a time, with two
workers each. The browsers and parallel checks shared four CPU equivalents,
8 GiB and zero swap. Peak memory was 5.2 GiB. Both [static preview checks](../e2e/pages.preview.ts)
also passed. The reference runs below checked all ordered stop pairs
again after narrowing the work done by single-stop departure boards.
The largest schedule differences were 8.17 ms for the pilot and 8.76 ms
for practice.

[GitHub Actions on `6c1a633`](https://github.com/shreeyam-01/GPS_with_database/actions/runs/51964422661)
then passed **748 browser cases** (187 per project, including pairing-only
and offline coverage), two static preview checks and all 224 server and
client tests at that revision. Both Windows builds matched and the Edge
walkthrough passed. The [Pages build](https://github.com/shreyam1008/aayo/actions/runs/51964420616)
published the rider files only. One initial download on the public site
failed at 390 px; the cause was not isolated. A fresh download at both
390 and 1280 px matched all 167 assets, the catalogue and manifest. The
English and Nepali route links, moving markers, Ratna Park → Panauti
saved trip and offline fare table worked at both widths.

| Scheduled reference | Stops | Ordered pairs | Direct options | Departures |
| --- | ---: | ---: | ---: | ---: |
| 42-route pilot | 209 | 43,472 | 9,332 | 115,896 |
| 48-route practice | 210 | 43,890 | 11,032 | 121,888 |

This comparison gives every vehicle a known timetable for the test.
The running [practice service](simulation.md#shared-local-service) starts
with 306 senders and 224 untracked vehicles. A live estimate depends on
recent readings in the right direction.

- **Screen walkthrough:** 74 states at 320 × 640, 390 × 844, 640 × 320
  and 1280 × 800 in both rider languages gave 592 Chromium views. The
  operator tools use English. Another 138 views covered 23 states per
  language at 150% text on the 390 and 640 px screens and 200% at 320 px.
  These runs logged no page exceptions or unexpected horizontal overflow
  in the sampled controls. Larger text was simulated by adjusting computed
  font sizes. This check cannot reproduce a physical phone keyboard.
- **Returning to a list:** open **Routes**, scroll to S8 and open it.
  **Back** restored the same offset in all eight configurations. On the
  320 px phone this was 2,963 px in English and 2,924 px in Nepali.
  In B1, expand the sheet and select Bhaktapur, then use browser Back.
  Both languages returned to 975 px on that phone. Previously both
  sequences returned to 0 across all six original configurations.
  Tapping **Routes** again now returns to 0. The [navigation tests](../e2e/scroll.spec.ts)
  also cover keyboard focus, a delayed GPS response, leaving a dialog via
  Back, switching trip options, moving a map pin and clearing a search.
- **Planning and arrival:** test [destination-first search](../e2e/discovery.spec.ts)
  from both the default and an explicitly selected board, denied location
  access, a pin on a stop and a journey with changes. Follow a selected
  ride past its boarding point and destination. A moving report 12 m past
  the destination should still say to wait for a full stop, without an
  expired arrival time. See [startup and search measurements](performance.md#navigation-and-search).
- **Returning to a trip:** the [walking tests](../e2e/walking.spec.ts)
  kept a 182 m walk at Koteshwor through failed downloads of the fare
  guide and suggestion form. Reopening the guide and retrying the form
  required no new walking worker. After disconnecting on the sign-in page,
  **Back to trip** kept both pins and returned focus to the trip summary.
  Switching rider tabs or reloading removed the pins.
  The [Nepali guide check](../e2e/guide.spec.ts) interrupted the fare
  stylesheet, reconnected and retried. The tempo filter survived.
- **Offline use:** the [account checks](../e2e/accounts.spec.ts) switched
  language and searched for Bhaktapur offline without a preference write.
  With the first session request blocked, reconnecting restored the test
  account without uploading a Koteshwor bookmark or switching away from
  Nepali. An open confirmation allowed cancellation but blocked changes.
  In separate tests with disposable server accounts, Chromium, Firefox
  and WebKit saved two explicit online language changes each and sent no
  offline change on reconnect.
  The [offline test](../e2e/offline.spec.ts) disconnected both the browser
  and the origin, opened a `/plan/` link in a fresh tab, read the fare
  table, reopened a bookmarked stop, planned a walk and recovered session
  access and vehicle markers on reconnect. In Firefox
  emulation the browser's `onLine` flag changed without an `online` event.
  The [local recheck](architecture.md#caching-and-drawing) covered that case.
  All 167 manifest files matched their sizes and SHA-256 hashes in each
  build. The practice download used 8,071,377 bytes plus a 151,027-byte
  catalogue, about 8.2 MB before browser overhead. The separate static
  preview manifest covered 8,072,096 bytes. The [pilot download over
  HTTPS](capacity.md#saving-the-map-offline) transferred about 2.77 MB
  with Brotli, including the manifest, worker and TLS framing.
- **Incremental GPS:** the [feed tests](../backend/test/feed.test.ts)
  reconstruct the full response at each simulated refresh, including
  changed or expired road sections, dwell times, withdrawals, clock changes,
  old client versions, fractional phone readings and fleet edits. A thousand
  reads mixing supported and unknown bases shared two response bodies and
  needed only one additional database snapshot after the initial read.
  Test the [opt-in full format](capacity.md#a-smaller-full-fleet) with
  both scheduled and variable-speed senders. Check a signed age, the public
  suggestion link, traffic shared by two units and an off-route unit on
  the same line. A missing column value must fail reconstruction. With
  no preference or an unknown format the ordinary `vehicles` array works.
  Give two readers the compact and ordinary formats three seconds apart.
  Each must reconstruct the same next frame from its own base. At nine
  seconds, only the earlier reader needs a complete replacement.
  The [browser check](../e2e/motion.spec.ts) verifies that a vehicle card
  updates from 18 to 23 km/h and disappears with its marker on withdrawal.
  The [write tests](../backend/test/telemetry.test.ts) cover per-device
  errors, assignment changes, rollback and retry. In a [separate
  replay](capacity.md#compression-and-traffic-detail), all 242 frames
  reconstructed from compact and incremental responses matched their
  database snapshots. Repeat with [radio faults](capacity.md#receiver-faults)
  to check that rejected reports and retries never freshen a reading.
  [Throttled Chromium](capacity.md#refreshing-a-visible-map) kept the
  selected vehicle through live updates at 300 and 2,000 senders.
- **Worker and phone controls:** the [practice test](../e2e/practice.spec.ts)
  checks disable, re-enable, assignment change, key rotation, restart,
  rejection of a phone claim without `Origin`, successful pairing with it
  and the resulting fix in a separate rider session. In the [fleet tests](../e2e/fleet.spec.ts),
  cancelling a confirmation returned to the device action or invitation
  field. At 640 × 320 the [phone sender](../e2e/tracker.spec.ts) kept
  **Stop sharing** visible while a new reading changed the status without
  moving the scroll position. Location samples were emulated.
- **Hardware and phone credentials:** `bun run smoke:mtls` exercised
  [both Caddy sites](deployment.md#mutual-tls-for-gps-hardware) on loopback.
  Connections without a certificate or with an untrusted one failed.
  The certified client still needed a token. The hardware site returned
  404 for the operator dashboard API. The public site refused hardware
  telemetry and assignment verification. A report from the compiled
  `aayo-gps` worker reached the rider feed. [API tests](../backend/test/api.test.ts)
  covered a phone taking over the same device, expiry and exact retries.
  The twelve practice and tracker cases passed across all four browser
  projects, including a pairing-only phone screen. After including the
  `pairingOnly` flag in the offline catalogue check, all 24 offline and
  tracker cases passed, including the eight tracker cases repeated here.
  [Separate TLS trials](capacity.md#mutual-tls-and-connection-reuse) verified
  10,230 uploads with up to 2,000 simultaneous GPS connections.
- **Native GPS:** the [gRPC tests](../backend/test/gps-rpc.test.ts) checked
  explicit zero speed and heading, invalid input, assignment revision,
  token rotation during a stream, the shared 250 ms rate limit, oversized
  messages, ordered receipts through half-close and recovery after a
  terminal stream error. An active call originally waited until the
  client's deadline on server shutdown. Draining the port before closing
  the listener released it in the shutdown test. The sender refused
  overlapping fixes and stopped uploading after losing authorization.
  Against a JSON-only site the gRPC worker failed startup even though
  the JSON worker could use the same certificate and token.
  The [mTLS rehearsal with gRPC](deployment.md#enable-grpc-for-trackers)
  also passed with the compiled worker and a generated Python client.
  Through Caddy, it checked a stream longer than 8 KiB, a JSON retry of
  a gRPC fix, accuracy and jump rejections and a phone taking over a
  live stream. [Separate Go clients](capacity.md#gps-over-grpc-or-json)
  compared encrypted traffic in both directions. These checks ran locally
  with temporary certificates.
  In a separate compiled-server check an idle stream expired at 45.014 s.
  A new stream delivered the next fix to the map. Stopping the server
  with a stream open took 0.12 s. The Python client saw `INTERNAL` through
  the proxy when that connection was cut. The last acknowledged fix
  survived and SQLite passed `quick_check`.
- **Riders with gRPC trackers:** ten [individual connection tests](capacity.md#individual-connections-for-both-riders-and-trackers)
  checked 46,800 receipts and 94,331 rider updates. The 5,000-tracker
  test used one mTLS connection per device with 1,000 independent
  rider connections. The separate [gateway trials](capacity.md#more-gps-streams-behind-one-gateway)
  reached 10,000 streams sharing 157 gRPC clients. The latter used
  moving vehicles and checked that each position advanced.
- **Recovery:** an isolated practice server stayed available after its
  worker was killed. A replacement reported for all 306 devices within
  18 seconds. Pausing put every fix past the prediction window at 48 seconds.
  After 304 seconds `/api/live` was empty and all 530 registrations and
  48 routes remained. Resuming restored reports.
- **Practice restart with the compact feed:** the existing 4 KiB-page
  database passed SQLite `quick_check`. The server and worker retained
  530 registrations and 306 enabled devices. Anonymous access to the
  operator fleet returned 401. Compare a compact read and twelve updates
  at 5.05 s intervals with ordinary full JSON carrying the same cursor.
  All 13 matched. Every device advanced at least once within 61 seconds,
  including simulated radio gaps. Mobile Chromium at 4× CPU slowdown kept
  a Koteshwor → Dhulikhel plan through another refresh. The operator
  sign-in screen, idle sender and Nepali map opened without a page error,
  external request or unintended location upload.
- **Separate live-mode fixtures:** the compiled rehearsal accepted 4,770
  reports from 530 devices through backup, restart and restore. The oldest
  reading at a cycle boundary was 9,802 ms. The load test used the 42-route
  catalogue with 307 of 307 devices updating. With a four-core quota,
  nine bursts of 500 full reads took 34 ms at p95 and 37 ms maximum.
  The oldest position was 10,018 ms old. In the earlier [paired runs](performance.md#separate-http-connections)
  with a smaller quota both server versions took 36 ms at p95.
- **HTTPS recovery:** the [arrival and edit trials](capacity.md#fleet-edits-during-guest-arrivals)
  delivered 56,110 complete live responses in the first cycle after
  renaming a vehicle. All returning riders received incremental responses
  in the next three cycles. The highest guest rate tested was 80/s. These
  local runs used shared connections. A [separate test](capacity.md#an-edit-with-riders-connected)
  verified connection reuse and one replacement per reader.
- **Limited outbound bandwidth:** the [loopback relay](capacity.md#limiting-outbound-traffic)
  measured within 0.1% of 500 and 1,000 Mbit/s under continuous load.
  All four proposed host trials passed locally with the corresponding
  limit. At 20,000 riders / 300 GPS, reducing the link from 1,000 to
  500 Mbit/s filled the 512-job queue during replacement. The trial
  stopped after 21 missed slots on both attempts. All 60 uploads
  completed before each shutdown matched their committed timestamps.
  The same workload passed with
  [90% of immutable bytes served elsewhere](capacity.md#serving-immutable-assets-elsewhere)
  in the model. Across 25 successful rate-limited trials including
  repeats, the driver verified 752,880 live reads, 42,200 uploads and
  118,213 other page requests. The client rejected the temporary
  certificate without its test trust root. The relay closed its listener
  on both success and an interrupted run.
- **Packaging:** the Linux standalone demo verified 196 embedded files
  and the Chromium walkthrough. Windows Edge passed on GitHub's hosted
  runner. Physical Windows and handset checks remain open. There was
  no field trial or operator feed.

**42-route pilot, 22 December 2026.** The catalogue had 209 stops.
The local unit run passed 197 tests, and the scheduled reference checked
43,472 timed journeys, 9,332 direct options and 115,896 departures.
The compiled live rehearsal accepted 4,770 reports from 530 devices,
including restart and restoration, with a maximum age of 9,808 ms at the
six cycle boundaries. The standalone Linux demo passed its mixed-fleet
and browser checks. See [service assumptions](service.md).

The detailed Android, elapsed-time and earlier release measurements below
belong to the named historical builds. They do not validate the expanded
pilot in the field. The longer 193-minute drive has not been repeated here.

[Local results](#local-results) ·
[What each check establishes](#what-each-check-establishes) ·
[Before a field trial](#before-a-field-trial)

- **At a stop:** [Which buses will pass](#which-buses-will-pass-new-baneshwor) ·
  [Direct rides](#finding-a-ride-without-a-route-code) ·
  [Choosing a bay](#new-baneshwor-when-a-bus-stops-reporting) ·
  [Diversions](#when-a-tempo-diverts-via-sundhara) ·
  [Boarding](#boarding-and-transfer-names) ·
  [Switching vehicles](#switching-vehicles-on-a-planned-ride) ·
  [Following a bus](#following-a-bus-through-new-baneshwor) ·
  [Private suggestions](#returning-to-a-ride-after-a-suggestion) ·
  [Changing recipients](#sending-a-note-after-switching-buses)
- **Changing rides:** [Transfers](#finding-the-next-ride-on-the-map) ·
  [First ride only](#when-only-the-first-ride-has-a-time) ·
  [Jagati](#from-three-boarding-stops-to-nagarkot) ·
  [Estimate accuracy](#how-close-were-the-estimates) ·
  [Queues and skipped stops](#when-a-bus-runs-slowly-or-passes-a-stop) ·
  [Maitighar](#changing-at-maitighar-with-live-reports) ·
  [Completed rides](#reopening-an-old-vehicle-link) ·
  [Valley edges](#allowing-more-time-to-change) ·
  [Valley crossings](#crossing-the-valley-in-elapsed-time)
- **On a phone:** [Android](#android-15-emulator) ·
  [Nearby stops and accounts](#rider-preferences-and-nearby-alternatives) ·
  [Returning to the map](#returning-to-the-map-after-android-home) ·
  [Switching apps](#switching-apps-during-a-gps-update) ·
  [Retrying GPS](#retrying-gps-at-ratna-park) ·
  [Small screens](#short-phones-and-screen-cutouts) ·
  [Larger text](#larger-text-on-a-phone) ·
  [Departures](#phone-departures-and-valley-coverage) ·
  [Nepal time](#nepal-time-on-a-phone-set-to-another-region) ·
  [Dialogs](#dismissing-a-dialog) · [Touch](#tapping-after-a-drag) ·
  [Crowded maps](#crowded-maps)
- **Operating the fleet:** [Assignments](#from-a-fixed-route-to-a-riders-phone) ·
  [Handing over a vehicle](#handing-over-a-vehicle) ·
  [Sharing a phone with the inbox](#gps-and-the-inbox-on-one-phone) ·
  [Stopping before a diversion](#suspending-a-mounted-phone-before-a-diversion) ·
  [GPS and recovery](#ingestion-recovery-and-private-delivery) ·
  [Full drive](#following-every-route-in-live-mode) ·
  [Stationary GPS and retries](#a-stopped-bus-and-a-retried-reading) ·
  [Losing GPS on S6](#when-a-whole-route-loses-gps) ·
  [Bends](#gps-on-a-bend-near-telkot) ·
  [Parked phones](#a-parked-phone-at-ratna-park) ·
  [Delayed GPS](#when-the-next-gps-report-runs-late)

To isolate a failure, run the affected step of [the release checks](#run-the-release-checks)
from the repository root. The [CI workflow](../.github/workflows/verify.yml)
uses Ubuntu 24.04 for these steps:

```sh
bun install --frozen-lockfile
bun run check
bun run check:aot
bun run check:data
bun run test:unit
bun run test:journeys
bun run test:practice
bun run build:all
bun run build:pages
bun run smoke:live
bun run rehearse
bun run test:load
```

Run the tests as a normal user. Rebuild `dist/aayo`,
`dist/aayo-gps` and `frontend/dist` together after editing the server,
worker, shared package or website.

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
| `check` | Bun checks both TypeScript projects, lints with zero warnings and checks formatting. |
| `check:aot` | Bun checks the server, GPS worker and portable entry points with `--aot`. The release workflow also compiles and runs the executables. |
| `check:data` | Runs the two checks below and [regenerates the benchmark charts in memory](benchmarks/README.md#add-a-comparison) to catch stale figures and inconsistent trial counts. |
| [Map validator](../tools/geography/check.ts) | Checks bounds, paths, landmarks, walking nodes and edges, place and road labels, coverage and compressed sizes offline. [Rebuild the map](geography.md#rebuild) separately to reproduce the extract. |
| [Catalogue checker](network.md#supply-an-operator-catalogue) | Validates the bundled or supplied JSON, including IDs, coordinate order, geometry, spacing and display contrast. An operator must verify the actual service. |
| `test:unit` | Exercises route projection, arrivals, transfers, storage, roles, device changes, cleanup, backup, shutdown, client state and [map placement](../frontend/src/map/markers.test.ts). Some tests start a loopback HTTP service or child process. |
| [Reference journeys](../tools/check-journeys.ts) | Compares the fastest trip for every ordered pair of pilot stops against a separate search over the [simulator schedules](simulation.md#check-the-journeys). Uses a fixed instant and calls the fleet store directly. |
| [Live smoke test](../tools/live-smoke.ts) | Starts the compiled live server on loopback with a temporary file database, generated credentials and synthetic readings. Checks mode separation, role enforcement, authenticated HTTP ingestion, public positions, notices and persistence across a restart. Old sessions must expire. |
| [Optional mutual TLS smoke test](../tools/mtls-smoke.ts) | With Caddy, OpenSSL and the compiled worker available, `bun run smoke:mtls` checks the separate GPS site, refused credentials and delivery to the map. |
| [Optional gRPC smoke test](deployment.md#enable-grpc-for-trackers) | With the same setup plus `grpcio-tools`, `bun run smoke:grpc` exercises the worker and a generated client through Caddy. A JSON retry must return `duplicate` for a committed gRPC fix. |
| [Riders and a GPS gateway](capacity.md#riders-and-a-streaming-gps-gateway) | Compare `bun run capacity 10 300 https-mtls` and `bun run capacity 10 300 https-grpc` for moving devices on the same ten-second schedule. Both require a client certificate and an individual device token. |
| [Live rehearsal](simulation.md#rehearse-the-compiled-live-server) | Registers 530 independent test devices on all 42 routes, sends reports over HTTP for six cycles and tests an online backup, restart and restore. The server's simulator is off. |
| [Optional capacity trial](capacity.md) | On Linux with systemd user services, `bun run capacity 10 300` starts a disposable live server and measures independent rider refreshes and device uploads. The [driver](../tools/benchmarks/capacity.ts) checks freshness, final stored timestamps and SQLite integrity. `bun run capacity:replay` compares WAL with in-memory storage and checks lossless feed reconstruction. |
| [Recovery with arrivals](capacity.md#fleet-edits-during-guest-arrivals) | With Caddy and OpenSSL installed, `bun run capacity 1000 300 https-recovery` checks that a rename reaches returning riders and new guests. It counts full responses, the extra page traffic and subsequent incremental reads through the proxy. |
| [Rider HTTPS](deployment.md#nginx-for-riders) | Add nginx with HTTP/2 to `PATH`. Run `bun run smoke:mtls --nginx` and `bun run smoke:grpc --nginx` with the GPS prerequisites. Check the served certificate through reload and rollback, session continuity, HTTP/2 negotiation, request limits, log fields and hardware isolation. |
| [One nginx service](deployment.md#nginx-for-both-sites) | With nginx and OpenSSL on `PATH`, run `bun run smoke:mtls --nginx-only` and `bun run smoke:grpc --nginx-only` (the second also requires Python with `grpcio-tools`). Verify that both sites share the proxy, untrusted trackers receive 403, JSON bodies are limited and long GPS streams continue past 8 KiB. |
| [Fixed-response comparison](benchmarks/nginx.md#bun-and-go-serving-the-same-bytes) | Use `bun run capacity:replay --frame` and the optional Bun and Go handlers. Check the base, response headers and compressed bytes before comparing CPU, memory and latency. |
| [Same-route rename](architecture.md#caching-and-drawing) | Compare `bun run capacity 1000 300 https-recovery 500 --nginx` with `bun run capacity 1000 300 https-rename 500 --nginx`. Check the new name, count all 1,000 first-cycle reads and require 980 name updates on the second run. |
| [Shared link](capacity.md#limiting-outbound-traffic) | Append `500` or `1000` to the recovery command to pace encrypted responses across the whole local test. Check the first five seconds separately from the full run. Compare `https-recovery` with [the same load after static caching](capacity.md#serving-immutable-assets-elsewhere) using `https-offload`. |
| [Fault and storage replays](../tools/benchmarks/replay.ts) | `bun run capacity:replay --receivers` checks the last accepted capture through drift, gaps, retries and rejected reports. `--checkpoints` compares three WAL thresholds twice and requires equal final fleets and section sample counts. |
| [Browser journeys](../e2e) | Starts the compiled demo at `127.0.0.1:32921` with in-memory SQLite and 600 simulated units. Exercises the map, boarding and transfers, nearby stops, account sync, the operator, sender pairing, encrypted suggestions and recovery from incomplete feeds. |
| [Shared local fleet](../e2e/practice.spec.ts) | Starts another compiled server and its supervised GPS worker on a free loopback port. Uses a disposable private data directory, an operator and independent rider profiles. |
| [Portable smoke test](../tools/portable-smoke.ts) | Runs the executable in a new directory with a broken HTTP proxy and no external assets. Compares every web response with the build. The [browser check](../tools/portable-browser.ts) covers movement, Nagarkot, a destination-first trip to New Baneshwor, the return direction, a change at Chabahil, Nepali times and sender cancellation with GPS off. |

The [Playwright configuration](../playwright.config.ts) uses one worker and
refuses to reuse an existing listener. Keep port 32921 free or set
`AAYO_TEST_PORT` to a free port. The [static preview](../tools/pages.config.ts)
uses a free loopback port or `AAYO_PAGES_TEST_PORT` after `bun run build:pages`.
Run `bun run test:pages` to exercise it locally. For a targeted
run use `bun run test:e2e --project=phone e2e/service.spec.ts`. Traces,
screenshots and video are off to keep test passwords and one-time device
tokens out of recordings. Avoid enabling request logging on these flows.

## Local results

Tested on 21–22 December 2026 UTC on Linux x86-64 with
Bun `1.5.0+9749a871a`, SQLite 3.54.1, Node
24.22.0, Python 3.14.4 and Playwright 1.66.1. The application at `7cec333`
pauses predictions [during a diversion](#when-a-tempo-diverts-via-sundhara)
and keeps the planned change visible [when a bus disappears](#returning-to-a-ride-after-a-suggestion).
The build, unit tests and journey checks below use this revision.

Unless otherwise marked, the additional phone and fleet measurements
use `d8facba`. Its Linux server matched `81af97b` byte for byte. The
changes to the app between `d8facba` and `98707a8` are confined to the
account form, registration and initial preferences. The exported route
catalogues matched byte for byte. The shared transit code was unchanged.

- Frozen install, TypeScript, Biome, builds, live smoke and rehearsal passed.
  The server build compiled 144 modules. Hono and Zod still compile some
  regular expressions at runtime. Rebuilding here reproduced all 92 web
  files and the [server binary](performance.md) byte for byte.
- **183 tests passed** with 78,555 assertions across 22 files. Both
  `bun run demo` and `bun run dev --port 5175` served the pilot, map, transfers
  and operator login. Ports 5173 and 5174 were already in use. The watched
  server restarted after an edit. Ctrl+C, termination and an occupied
  port each stopped the companion process.
- At `7cec333` all **500 browser cases passed** in 13.1 minutes on one worker without
  retries: 125 cases per project in Chromium, mobile Chromium, Firefox
  and WebKit. They include [signing up in Nepali and leaving inbox sign-in
  as a guest](#rider-preferences-and-nearby-alternatives), [another S6 serving
  Telkot during a GPS interruption](#when-a-whole-route-loses-gps), keeping
  the intended direction during a diversion and checking GPS on return
  from the suggestion form.
- At `8b41314` 455 of 456 browser cases passed. In Firefox, a test that
  paused the browser clock still showed the age of the previous reading.
  Delaying JSON parsing after the response finished reproduced the test
  failure in Chromium, Firefox and WebKit. The boarding prompt stayed
  cleared. The [two affected checks](../e2e/discovery.spec.ts) now advance
  the paused clock one frame at a time until the new age appears. All 64
  repetitions passed on the same application build.
- The portable executable passed with Chromium on Linux. The test compared
  all 92 embedded files, checked the 530 vehicles against their assigned
  routes and verified that only the executable was in the test directory.
  The [browser check](../tools/portable-browser.ts) at `ed0e219` opened the
  second B12 departure from Babar Mahal at 320 × 568, checked the boarding
  guide in the reverse direction and switched B12 buses on the way back
  without losing either stop. The test also continued a trip from Chabahil
  to Aakashdhara in Nepali. It checked that the boarding, arrival and pairing
  expiry times used Devanagari digits and Nepali morning or afternoon labels.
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
  89,304,016-byte Linux executables. Compare Windows checksums separately.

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

The following short rehearsals, upgrade and outage checks used the
compiled service at `7cec333` unless a different build is named.

- `bun run rehearse` accepted **4,770 reports** from 530 separately
  registered senders. All 530 moved. The oldest reading at the six
  cycle boundaries was 9,804 ms. Backup, restart, restored readings and
  fresh reports from all devices passed. Earlier, at `9de3d4e`, the same
  check gave 9,802 ms in the checkout and 9,803 ms in a fresh source
  archive. To check both ends of every route,
  [run the 155-minute rehearsal](simulation.md#follow-every-vehicle-to-both-terminals).
- A separate private HTTPS rehearsal used Caddy 2.11.9, temporary TLS
  credentials, the compiled live server and synthetic positions. After
  provisioning, 300 staggered groups reported over 60.21 s. All 530 vehicles
  moved and the oldest observed reading was 10,806 ms. The 4,770 reports
  took a median of 1.30 ms, with p95 of 2.39 ms and a maximum of 19.30 ms
  on loopback. The online backup contained all 530 fixes and an encrypted
  suggestion. After restart and
  again after restoration, old sessions expired, the vehicle returned
  and the enrolled browser could read the note after signing in. All
  6,077 access entries omitted request details and response headers.
- Two ten-minute HTTPS runs at `3591e2c` used the earlier Linux server
  with its simulator off. In the first run, each of 530
  synthetic devices sent an initial fix and 60 more at ten-second intervals.
  Across 602 public snapshots, all **32,330 distinct reports** matched
  the submitted position, speed and heading. The direction of travel
  matched the schedule. The largest difference in distance along the
  route was 1.209 mm against a 5 cm test tolerance. The oldest fix was
  10,909 ms old. The feed showed 167 terminal turns and 1,298 intermediate
  stops across all 40 routes. Each of 61 SQLite checks found one current
  fix per device.
  One more round after restart and another after restoration brought the
  total to **33,390 accepted reports**. These [local measurements](performance.md#ten-minutes-of-live-ingestion)
  check how the service handles ideal inputs. Actual GPS accuracy will vary.

  The [position generator](../backend/src/simulator.ts) keeps moving readings
  at least 4 mm inside their leg before rounding so a bus cannot skip its
  wait. Checking the first and last millisecond of travel on every leg in
  both directions gave 1,668 readings. After projection and rounding all
  stayed more than 2 mm inside the leg.
- The first trial recorded aggregate results. Cached snapshots skipped
  some reporting times, so a second ten-minute run recorded the synthetic
  timestamps and distances for 3,001 batches. Replaying them reproduced
  all 32,330 projected distances and the oldest reading and maximum error
  in each of 602 snapshots. The largest error was 1.175 mm. A separate
  calculation from route shapes, speeds and waits agreed within 0.004 mm
  on the snapshot maxima and matched all 167 turns and 1,311 intermediate
  stops. Both runs used synthetic coordinates on the route.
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
- On the Linux portable build at `98707a8`, one test office accepted invitations for
  five vehicles and a driver accepted a sixth. Signed-out riders in Chromium,
  Firefox and WebKit sent 25 suggestions in English and Nepali. The office
  received 23 across two pages and the driver received two. All 11 inbox
  views matched, including after deletion and reload. Both inboxes hid
  the notes after two minutes. No note text appeared in the public feed.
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
  observed reading was 9,848 ms. Restoring the snapshot with `SIM_FLEET=0`
  preserved the assignment and rider preferences, expired the old session
  and accepted a new report.
- A one-line operator catalogue changed B1's code and fare and reversed its
  shape and stop list. Open tabs in all three engines refreshed without
  reloading. Startup rejected a catalogue missing the assigned route.
- A separate live process received one B1 reading, then no signal for
  five minutes. In mobile Chromium the ETA disappeared after 45.15 s and
  the vehicle after 300.14 s. The stop list and operator assignment stayed
  available. The same tab showed the vehicle and ETA 5.35 s after a new fix.
  This used elapsed time, including the wait for the next poll.
- Caddy validated the [proxy configuration](../deploy/Caddyfile).
  `systemd-analyze verify` (systemd 259) accepted the [service unit](../deploy/aayo.service)
  in a temporary filesystem with the release paths from the deployment
  guide. These rehearsals used loopback. Public DNS, certificate renewal
  and startup on a production host remain untested.
- [Load, transfer sizes and browser timings](performance.md) are separate
  measurements. The hosted workflow has no performance thresholds.

### Returning to a ride after a suggestion

Open a vehicle with an [enrolled recipient](suggestions.md#set-up-one-recipient).
Choose **Leave a private suggestion**, check the vehicle and recipient,
then send a test note or go back. **Back to vehicle** should restore the
chosen departure. Pressing the browser's Back button again should return
to the plan. Opening the link on a different phone should show the public
form without the trip.

At `8b41314`, returning from the form lost the trip on all 24 selected
rides. We repeated these B12 journeys at `a89637e`, `d8facba` and `98707a8`
in English and Nepali in Chromium, Firefox and WebKit. Riders started at Koteshwor or Sanga and
chose either a direct ride to Jagati or the first ride towards Nagarkot.
In each run all 24 kept their departure and both stops, including six form reloads.
The trips to Nagarkot still offered **Rides from here** at Jagati. The
12 private deliveries reached the intended test driver or office. No
passenger cookie or itinerary accompanied a delivery.

Additional checks used controlled responses and interruptions:

- Across 12 stalled requests, **Back** worked during both the form
  download and the recipient check. After six interrupted downloads,
  riders could return to the bus or try the form again. Across 18 offline
  returns, a delayed reading kept the marker with a warning. An expired
  reading removed it. The planned change survived both and the vehicle
  returned on reconnection.
- In 36 keyboard and touch returns the boarding and alighting instructions
  stayed in view, including at 320 × 480. From the focused vehicle card,
  two Tab presses reached **Rides from here**. In 30 returns after a reload,
  we delayed the first GPS response. Focus moved from the route heading to
  the card only if the vehicle appeared and the rider had left focus and
  scroll position alone.
- We checked copied links, recipient changes and unavailable boxes, plus
  144 layouts from 320 to 1,440 CSS pixels wide and eight axe checks in
  Chromium. These checks cover selected interactions and accessible names.
  Screen reader and physical keyboard trials are still needed.

**If the bus leaves service while you write.** We took B15 from Babar
Mahal with a planned change at Maitighar for T1 to Thapathali. During
the form, we sent a GPS position off the route or had an operator disable
the selected bus. We delayed the first GPS response on return. The earlier
version briefly offered boarding again on all 12 returns, for 2,007–2,042 ms.

In the repeat at `7cec333`, **Checking GPS…** kept the planned change
available while waiting for that first update. Across 24 returns with
delays of 2 and 6.2 seconds, no boarding instruction, alighting time,
progress or next stop appeared for the unavailable ride. Each rider
could switch to the one other bus allowing four minutes for the change.
The 72 requests for recipient details and delivery carried no passenger
cookies or trip references. The test driver and office each opened and
deleted their own half of the 24 notes while parked.

Replaying the withdrawal, a completely empty feed and a direct link at
nine phone sizes showed why the warning's position matters. **Vehicle
signal unavailable** had been partly or completely out of view in
342 of 486 observations. Moving it above the route details kept it visible
in all 486, including all 162 planned changes. **Other departures** was
visible in all 216 cases with a replacement for the selected stops.
It opened the vehicle list with the eligible ride first.

In 54 controls with a test clock, ordinary polls and quick returns kept
the existing card. After a missed poll, a successful refresh restored it
without taking focus away from a rider who had already moved on. A failed
request showed a warning. Estimates expired after 45 seconds and positions
after five minutes. All 18 retries picked up the withdrawal. A separate
outage notice can leave less room at 320 × 480; expand the panel to see
the change if needed.

At `d8facba` and `98707a8` the [Android 15 emulator](#android-15-emulator)
also served as a mounted phone in live mode. An operator registered a B14
bus and the test driver paired it and enrolled an inbox. On **Sundhara → NAC**,
the phone sent 28 authenticated B14 fixes per run. All three guest tabs
read the feed 31 times each.
Only riders going towards Ratna Park saw this departure. After leaving
Sundhara, a guest using Nepali sent a suggestion and returned to the same
marker and **Get off at NAC** instruction. Boarding stayed cleared. The
instruction disappeared after passing NAC. There were no inbox requests
from the phone during sharing. Once parked, the driver stopped sharing,
the server revoked the sender credential and the driver opened the note
and deleted it. The positions came from the emulator.

### Sending a note after switching buses

We tested **Babar Mahal → Maitighar → Thapathali** with three guests and
three signed-in riders. Each opened a suggestion, discarded the draft,
switched B15 buses and opened a new form. Changing buses moved the
departure by 33 seconds. The new form was empty and named only the
replacement vehicle and its recipient.

| Bus | Recipient | Time to change to T1 | Offered for this trip |
| --- | --- | ---: | --- |
| Valley 15 | Test driver | 303.9 seconds | Yes |
| Valley 31 | Test fleet office | 270.9 seconds | Yes |
| Valley 96 | None | 203.9 seconds | No, under four minutes |

We sent each note 22 seconds after the selected departure. The 18 requests
to look up recipients and send notes carried no passenger cookies or trip
details. **Back to vehicle** kept the new bus and the change at Maitighar.
The boarding prompt stayed cleared. All six riders continued on T1 without
a reload. The driver and office made no inbox reads during the drive. On
opening their inboxes afterwards, each received exactly three notes for
its own vehicle. Deletion succeeded in both inboxes.

In each run the compiled live server received 528 authenticated reports
from the three buses and one tempo across 132 public snapshots in 656 seconds.
Each phone view read the feed 124 times at `d8facba`. At `98707a8` the
Nepali Chromium view read it 125 times and the other five read it 124
times each. At `7cec333` the six views made 744 feed requests, 124 each.
All runs used Chromium, Firefox and WebKit in both languages, synthetic
positions and separate test accounts.

### Handing over a vehicle

We followed the [driver guide](tracker.md#driver-guide) in English and
Nepali, checking all 18 labels. A mounted Android 15 emulator reported
positions on B14 near Sundhara. The driver used WebKit and the office
used Firefox on separate test accounts. We also opened the passenger
form in two guest sessions, leaving one draft open during the handover.

1. Cancel pairing before sharing. No location reached the server. Pair
   again, start sharing and decline the suggestion invitation while parked.
   The vehicle kept reporting without a suggestion link.
2. Accept a new invitation, then stop GPS. The map marked the last
   position as delayed at 50, 145 and 290 seconds. At 307 seconds the
   marker and card were gone. The passenger link still worked: the
   driver received a note before and another after the marker expired.
3. Pair again. Disconnect the driver inbox while parked. GPS continued.
   Invite the office and accept on its own browser. Submitting the old
   draft returned HTTP 409. Reopening the old link showed no form.
4. Disable the sender in the operator portal. Its next update returned
   HTTP 401. The office still received a new note. The two earlier notes
   stayed in the driver's inbox.

| Application | English | Nepali |
| --- | ---: | ---: |
| `d8facba` | 397.1 s | 397.9 s |
| `98707a8` | 397.8 s | 398.5 s |
| `7cec333` | 397.2 s | 397.6 s |

Each pair covered 28 accepted GPS reports, 8 inbox reads while parked,
6 delivered notes, 2 rejected drafts and 36 layout checks at widths of
320, 390 and 412 CSS pixels. The guides gained advice about stopping
offline and suspending the feed before a diversion. The control names
stayed the same. For `98707a8` we rechecked the printed proof and the
recorded control names; the original Markdown draft was unavailable.

In separate short checks, a guest submission sent the site origin as
its referrer and omitted the trip path, query and cookies. The public
feed can show a committed location before the sender sees HTTP 202.
We matched responses by the exact GPS timestamp. Delaying the response
observer by 1.8 seconds made two of six comparisons wait at `d8facba`
and `7cec333`, and three of six at `98707a8`.

The reverse can happen too. In both languages at `98707a8`, after we paired
again and the phone reported stopping, the first public snapshot we checked
still showed 18.52 km/h. The snapshots were 978 and 992 ms old, within the server's
one-second cache. Each contained the last moving reading. For the parked
handover, wait for the public reading to reach the timestamp of the
accepted stationary fix. The totals above exclude these short checks.

### GPS and the inbox on one phone

What if the driver uses the mounted phone to read suggestions? We tried
three ways to stop while parked on B14 between Sundhara and NAC. Each
trial used a new pairing code and a simulated 55 m drive in the Android
15 emulator. We repeated the sequence in English and Nepali.

- Navigate from `/tracker` to `/inbox`. The server revoked the temporary
  sender key. The note opened only after tapping **Read suggestions**.
  Pressing Android Home hid it. Returning to the inbox required another
  tap to read it; going back to the sender showed an empty pairing field.
- Press Android Home on the sender page. Sharing stopped and the server
  revoked the key. Returning to the page did not restart GPS.
- Disconnect the phone from the service. Tap **Stop sharing** and reconnect
  about 14 seconds later. The phone stopped reporting, but the revocation
  request failed. The temporary key was still active on the server. The
  operator disabled the device, clearing the key and the last public
  position. The driver could still open the note.

| Application | English | Nepali | Reports accepted across both languages |
| --- | ---: | ---: | --- |
| `d8facba` | 130.9 s | 137.9 s | 23 GPS reports |
| `98707a8` | 134.8 s | 136.3 s | 24 GPS reports |
| `7cec333` | 134.7 s | 135.2 s | 24 GPS reports |

Each pair of runs covered 6 pairings, 6 inbox reads while parked and
30 public snapshots after stopping. The last reading time stayed
unchanged in every snapshot. Pairing and location reports omitted the
account cookie. Inbox reads required the signed-in driver. The offline
intervals lasted 13.68 and 13.67 seconds at `98707a8`, and 13.69 and
13.66 seconds at `7cec333`. In each case the operator needed to
[disable the device](devices.md#recover-move-or-retire-a-unit)
to revoke the key immediately.

### Following every route in live mode

An external client drove 530 synthetic devices for 155 minutes through a
loopback HTTPS proxy with the server simulator disabled. We repeated this
before and after the [GPS bend correction](#gps-on-a-bend-near-telkot).
After registering the vehicles and devices, send an initial reading from
each unit. Split the fleet into 50 groups, send one group every 200 ms
and read the public feed once a second. Keep each group's timestamps and
the distances returned by the server. Reconstruct the expected positions
independently from the exported route shapes, speeds, vehicle spacing and
waits at stops.

Each completed run covered 493,430 distinct reports in 46,501 batches and 9,302
public snapshots. Every vehicle turned at both ends of its route and
served each of its scheduled stops in both directions: 11,076 boarding
positions in total. All 931 SQLite checks per run found one current fix
per vehicle. The oldest public reading was 10,905 ms in the first two runs.

- At `81efd14` the feed showed 2,598 terminal turns and 20,304 intermediate
  stops. The largest difference from the independently reconstructed
  distance was 4.447 mm.
- At `81af97b` the feed showed 2,593 terminal turns and 20,290 intermediate
  stops. The independent calculation differed by at most 3.175 mm. Using
  the simulator's own distances gave a maximum difference of 3.178 mm.
- At `98707a8` the feed showed 2,600 terminal turns and 20,296 intermediate
  stops. The oldest reading was 10,916 ms. Both calculations gave a maximum
  difference of 3.963 mm after rounding, on B11.
- The repeat at `7cec333` recorded 2,601 terminal turns and 20,298
  intermediate stops. The oldest reading was 10,906 ms and the largest
  delay starting a batch was 5.3 ms. The maximum difference was 3.091 mm
  on S5, or 3.090 mm using the simulator's distances.

These differences measure rounding and projection with ideal inputs.
In each run the online backup retained all 530 fixes, assignments and an encrypted
test note. Every fix then advanced. Sending one more report per device
after restart and again after restoring the backup brought the total to
494,490 accepted reports per run. Each time, the old browser session expired and
the recipient could still open the note after signing in. See the
[timings and memory samples](performance.md#following-every-route-over-https).

The [operator command](simulation.md#follow-every-vehicle-to-both-terminals)
uses local HTTP. We ran `bun run rehearse --full` in fresh source archives.
Each run in the table logged 32 checkpoints. Every vehicle turned at both terminals
and covered all its scheduled stops. Across the fleet that meant 11,076
boarding positions at cycle 930 and 494,490 accepted reports including
the checks after restart and backup restoration.

| Source archive | Boarding positions at cycle 900 | Oldest reading at a cycle boundary | Elapsed time |
| --- | ---: | ---: | ---: |
| `9de3d4e` | 11,074 | 9,822 ms | Unavailable |
| `a89637e` | 11,073 | 9,824 ms | Unavailable |
| `a89637e`, repeat | 11,074 | 9,832 ms | 9,303.3 s |
| `d8facba` | 11,073 | 9,825 ms | 9,303.4 s |
| `b2ae1a9` | 11,073 | 9,823 ms | 9,303.3 s |
| `98707a8` | 11,073 | 9,830 ms | 9,303.5 s |

On the first two runs a separate reporting script failed after the command
exited successfully. We checked the exit status and all checkpoints in
the original logs. The corrected script also saved the elapsed time,
compared the build with the local checksums and verified removal of the
temporary databases.

The HTTPS summary originally assumed a fixed write-ahead log size. That
check failed after the `7cec333` drive completed. All 931 samples still
contained 530 fixes. The [storage table](performance.md#following-every-route-over-https)
now shows both sizes and the summary checks the sequence of samples.

#### Interrupted drives

At 23:29 UTC on 21 December, several trials at `7cec333` missed their
checks on the same Linux host. The HTTPS client stopped on a combined
position and age check. The [Jagati drive](#from-three-boarding-stops-to-nagarkot)
stopped after 239 snapshots. All three browsers following M6 had 19–22
second gaps between accepted samples. The [Valley trips](#crossing-the-valley-in-elapsed-time)
starting at Banepa, Shivapuri Park and Nagarkot also failed an age or
position check.

On all ten journeys, the longest gap between recorded GPS timestamps
for the same selected vehicle occurred in that minute. These gaps were
18,518–20,316 ms long. This measures the positions we saw, so it can
include a reading that a phone missed. The oldest reading that passed
was 17,699 ms old, on the ride from Tokha. The original check discarded
the three readings that failed before writing their age or distance.

The first source-archive rehearsal at `7cec333` ran all 930 cycles
and observed both terminal turns for every vehicle. It stopped at the
coverage check with 11,070 of 11,076 boarding positions. The ten-second
report interval leaves little margin for observing a 12-second stop.
That run did not log individual capture times, so it cannot establish
which observations were missed or why.

To see how much a gap could hide, we used the complete HTTPS recording
at `7cec333`. From each vehicle’s timestamps, route and speed we worked
out when it was waiting at a stop. Then we left out one ten-second round
at a time, keeping all other timestamps fixed. Of 930 such replays, 779
lost at least one boarding position, 37 lost exactly six and the worst
lost 12. Every replay still covered both terminals for all vehicles.
This illustrates the effect of a missing round. The interrupted rehearsal
sent all 930 rounds and we cannot reconstruct its timing.

Memory and disk I/O pressure rose while several browser suites were
running. The original logs cannot distinguish a delayed sender from
a delayed read or a position error. We kept the incomplete runs separate,
ran fewer browsers together and added separate measurements of report
age, timing and position error. The Valley comparison still requires a
reading younger than 18 seconds and agreement within 6 mm with the
simulated path. This tolerance measures the calculation on synthetic
coordinates. It says nothing about the accuracy of a physical receiver.

### When a whole route loses GPS

Plan **Telkot → Nagarkot** with 13 S6 minibuses reporting. We followed
**Test 0033** on three guest phones and kept the departure list open on
three others. These were English and Nepali views in Chromium, WebKit
and Firefox. The phones stayed online. We withheld 429 reports from the
13 devices over 330 seconds, including the selected minibus's departure
from Telkot. The other 517 vehicles kept sending positions.

1. When the last fix was 47.89–47.98 seconds old, the card showed
   **Signal delayed. Last position only.** Boarding, alighting, next stop
   and estimates disappeared. The map kept the last position. The list
   kept the S6 route and said there was no departure estimate.
2. At 302.90–303.11 seconds, the marker and card disappeared. The route
   still showed all 11 stops. There were 32 public snapshots without S6.
3. **Test 0513** returned first on the Telkot list, within 4.60 seconds
   of restarting the groups. The selected minibus was still missing.
   When its own fix arrived, all three cards recovered within 3.22 seconds.
   Each showed **Get off at Nagarkot**. The vehicle had passed Telkot;
   it never returned as a boarding option.

In a shorter control, the same devices missed seven cycles and resumed
before the departure. **Board at Telkot** returned on all three cards.
Neither run required a reload. In the longer drive, 20,241 authenticated
reports appeared across 381 distinct snapshots, including two control
reads. We reconstructed the positions from the exported roads and batch
timestamps. Directions matched, and the largest difference along a route
was under 1.23 mm with these ideal inputs. See the
[concurrent request measurements](performance.md#live-gps-and-passenger-requests-together).

We repeated the 330-second interruption and recorded the stop list as
each group came back. The same 20,241 reports appeared in 380 snapshots.
While **Vehicle signal unavailable** was still on screen, **Next departure
at each stop** showed 2 minutes at Muhan Pokhari and 8 minutes at Telkot.
Of the five minibuses then reporting, only **Test 0513** would serve those
stops towards Nagarkot. All three views kept **Test 0033** off the map
until it reported again. Its own arrival estimate was then 26 minutes
to Nagarkot. The [browser test](../e2e/discovery.spec.ts) replays this
order of events with two vehicles. It also checks that **Back** lists
only the one still due at Telkot.

At `98707a8` we repeated both interruptions and the shorter control.
In the first long run, 20,241 authenticated reports appeared across 380
distinct snapshots. The warning appeared after 47.89–47.97 seconds and
the marker disappeared after 302.90–303.13 seconds. Departures returned
within 4.63 seconds of restarting the groups. The original cards returned
within 3.25 seconds of their own fix. The largest distance difference was
under 1.18 mm. The second long run again showed the two estimates from
Test 0513 before Test 0033 returned, this time with **2:15 AM** or
**२:१५ पूर्वाह्न** as the arrival time at Nagarkot.

At `7cec333` the delay warning appeared after 47.89–47.98 seconds and
the marker disappeared after 302.90–303.14 seconds. The list recovered
within 4.65 seconds and each card within 3.23 seconds of its own fix.
All 20,241 authenticated reports appeared across 380 distinct snapshots.
The largest distance difference was under 1.18 mm. In the repeat,
20,241 reports appeared in 381 snapshots. All three phones showed
**Vehicle signal unavailable** without offering another departure during
the complete outage. **Other departures** appeared when Test 0513 could
serve Telkot. Test 0033 stayed unavailable until its own signal returned.

### GPS on a bend near Telkot

Two S6 minibuses passed the same bend in opposite directions at 16 km/h.
Each test device sent three authenticated readings ten seconds apart to
the compiled live service. The middle reading was 30 m south of the road,
with the correct heading. This put it closer to a different part of S6.

At `1803c1b` both vehicles appeared 671.544 m back along the route shape.
The Telkot → Nagarkot and Muhan Pokhari → Kharipati lists swapped vehicles
and both ride cards lost their boarding and alighting instructions. At
`81af97b` the [previous reading](architecture.md#distinguishing-nearby-stretches-of-road)
helped keep each vehicle on the right stretch of road. The difference was
3.524 m in both directions. All 12 phone views kept the correct ride:
one list and one card per direction in Chromium, Firefox and WebKit.
The feed still returned the coordinates and time the devices sent.

**What if the course is exactly 45° off?** We repeated the drive with
the same positions and added 45° to the middle heading. At `98707a8`,
rounding when the bearing wrapped past north excluded the correct road
for the downhill minibus. Nine of the 12 views showed the wrong vehicle
or lost the ride. Allowing for rounding in the cosine comparison restored
all 12 views. Both distance errors were again 3.524 m.

We tried 1,667,808 combinations of position, direction and heading,
comparing 45° with values one millionth of a degree to either side.
In 5,487 cases, accepting the alternative just inside the limit changed
the result to the expected stretch. At exactly 45°, the previous matcher
rejected 2,089 of these alternatives; 2,056 results put the vehicle in
the wrong direction or more than 100 m away along the route. The updated
matcher accepted all 5,487 and made neither error in that subset.

The [API test](../backend/test/api.test.ts) also checks a stopped vehicle,
a gap over 45 seconds and recovery after leaving the route. The [geometry
tests](../packages/transit/src/transit.test.ts) cover a real change of
direction on S9 and turns at the ends of M6 and S7.

To stress the matcher across the pilot, sample 17,613 points 25 m apart
in both directions. Move each point in eight compass directions, keeping
the heading exact. For each offset, compare 281,808 matches with and
without an accurate previous fix ten seconds earlier at route speed.
Use a single fix where that previous position would be past a terminal.

| Offset | Wrong direction, single → paired | Wrong next stop, single → paired | Over 100 m along the route, single → paired |
| --- | ---: | ---: | ---: |
| 5 m | 316 → 6 | 1,100 → 846 | 0 → 0 |
| 15 m | 1,074 → 4 | 3,478 → 2,559 | 166 → 0 |
| 30 m | 2,428 → 10 | 7,128 → 4,988 | 638 → 2 |

All 35,226 unshifted samples matched. A correct direction can still give
the wrong next stop: an error along the road can move a vehicle across a
boarding point. The largest remaining distance error was 353.324 m.

A separate in-memory test drove 530 devices through 493,430 readings per
scenario. Each fix replaced the previous one in SQLite. With exact inputs
both versions matched every direction and next stop. Giving each device
a fixed offset of 5, 15 or 30 m reduced wrong directions from 2,402 to 31
with the updated matcher. With a new offset inside that radius each time,
up to 20° of heading error in motion and random headings at rest, the
count fell from 7,360 to 6,069. The new rule corrected 1,368 directions
and introduced 77 errors in that last run. Of the remaining errors, 5,912
were at rest, when a receiver can lack a reliable heading.

These artificial offsets test specific failure cases. They cannot predict
how often a rider will see the wrong bus. [Check real trips](#before-a-field-trial)
with an operator before relying on the estimates.

### When a tempo diverts via Sundhara

**At Maitighar, can I still board this tempo?** A dot close to the route
cannot answer that. If the card says **Off route. Predictions paused.**,
look under **Vehicles** for another one marked **Board at Maitighar**.
Operators should [suspend reporting before a known diversion](devices.md#when-a-vehicle-will-skip-stops).

We gave six synthetic tempos separate GPS credentials and the same T1
assignment. In each direction one followed T1, one reported while taking
a different road and one took that road with the device disabled by an
operator. The detour joined parts of M1 and B18 via Sundhara between
Bhrikutimandap and Thapathali. It skipped Bhadrakali, Singha Durbar and
Maitighar, passing no closer than 527 m to Maitighar (rounded).

At `98707a8`, the 250 m matching limit let **Tempo 04** reappear for
Maitighar → Kupondole even though it was heading towards Ratna Park.
**Tempo 01** made the opposite mistake near Thapathali. At ten-second
intervals we found 30 wrong-way entries on the phone lists, including
six in Nepali on an Android 15 emulator. In a separate replay, forcing
the same readings to show **Off route** still reversed the selected
terminal in 36 of 36 cases. All 12 attempts to open **Show full route**
lost the boarding and alighting stops.

Repeating the drive with [two readings to confirm a return](architecture.md#returning-from-a-diversion)
gave no wrong-way entries in 1,121 inspections across 19 signed-out phone
views. We recorded 59 public snapshots and checked all 132 ordered pairs
of T1 stops in each. Of 7,788 searches, 2,545 had a timed ride and 5,243
showed the route without a time. All 3,657 boardable rides matched the
eligible vehicles on the map. No disabled device supplied a departure.
The server accepted 252 reports and rejected both attempts while disabled.

In the [Android 15 emulator](#android-15-emulator) we also replayed
40 authenticated reports. In English towards Kupondole and in Nepali
towards Ratna Park, we opened **Show full route → Vehicles**, switched
to the only other tempo serving Maitighar and used **Back** twice. Both
stops and the original trip survived. A direct vehicle link showed
**Direction unknown** and both terminals. On the first nearby fix the
marker still had a pause badge. Its arrow and times returned together
on the next moving fix.

**GPS cannot tell us the driver's plan.** The two diverted tempos were
still offered for 444 rides involving skipped stops before the first
pause. After that point, the count fell from 165 at `98707a8` to zero.
Estimates paused at 80 seconds towards Ratna Park and 140 seconds in the
other direction. The tempos physically rejoined T1 after 513.4 seconds.
Estimates resumed at 460 and 530 seconds respectively. On the earlier
return, the roads ran close enough in the same direction to pass the
checks. All three skipped stops were already behind that tempo in the
projected stop order.

**How we chose the return checks.** We compared 26 rules on 86 synthetic
bypasses of 23 assigned routes. Each used two other pilot routes to join
stops on the assigned line, with at least one omitted stop 100 m or more
from the bypass. Try both directions with five- and ten-second readings.
Once the actual path has gone more than 60 m from the assigned route,
count each reading before the return that still offers boarding at an
omitted stop. The last column separately counts moving readings still
paused in the first 45 seconds after returning.

| Input | 250 m limit | 60 m limit alone | 60 m and two readings | Still paused after returning |
| --- | ---: | ---: | ---: | ---: |
| Exact | 2,817 | 395 | 4 | 0 of 846 |
| Up to 30 m position and 20° course error | 2,868 | 434 | 37 | 59 of 857 |
| Same errors, half speed and a 32 s queue | 6,286 | 1,235 | 83 | 118 of 853 |
| Up to 30 m and 45°, normal speed and a 32 s queue | 3,404 | 761 | 31 | 233 of 840 |

These counts are GPS samples. An individual trip can contribute many.
The four remaining exact errors were on B16 near Kalanki, where the roads
almost coincide. Even with exact GPS, a rider can see a departure before
the vehicle leaves its route. These routes are test inputs only.

We also tried a single bad fix followed by nine readings on the assigned
road. With exact GPS, [the return checks](architecture.md#returning-from-a-diversion)
restored estimates on the second good reading in all 34,209 moving tests,
1,496 departures from intermediate stops and 160 terminal departures.
With up to 30 m of position error and 20° of moving course error, 23
moving tests resumed in the wrong direction and 15 still had no estimate
after nine readings. For each moving course, and again for both together,
we tried 17,368 pairs at each of 29.999999°, 30° and 30.000001° of course
error. All pairs at or below the 30° limit passed; all above it stayed
paused. Check both directions on the actual roads and receivers before
setting a local tolerance.

### Suspending a mounted phone before a diversion

We tried two situations on **T1 towards Ratna Park**. An Android 15
emulator supplied the location of Tempo 21 to the [mounted phone page](tracker.md).
Three signed-out browser tabs followed the vehicle, departures at Singha
Durbar and departures farther along the route at Bhrikutimandap. We
matched the GPS timestamp in each tab to the accepted reading before
checking the display.

1. **Unexpected GPS displacement.** At 112.6 m from the route the
   dashboard changed from **Live** to **Off route**. The phone still
   said **Location accepted**. The map showed a pause badge and both
   stops lost their departures. Returning to the route while stationary
   kept estimates paused. They returned after a further 24 m of travel
   towards Ratna Park.
2. **Known diversion.** While the phone was stationary, the operator
   [disabled the device](devices.md#when-a-vehicle-will-skip-stops).
   The next report failed and the phone showed **Access ended**. The
   marker disappeared. Re-enabling the device showed **No fix** and
   left the map empty. After returning to service, the driver paired
   again. A fresh reading restored the departure at Bhrikutimandap
   without offering the skipped boarding at Singha Durbar.

The English and Nepali runs at `7cec333` totalled four pairings,
25 accepted mobile reports, two rejected reports and 114 feed reads
across six guest tabs. Check a physical phone and the actual boarding
areas before relying on these results in service.

### Reopening a fleet after a route change

We upgraded a SQLite fleet from `98707a8` with 480 devices: six in each
direction on all 40 routes. Each group reported from 0, 59.99, 60, 60.01,
120 and 251 m off the assigned road. The new server paused estimates for
240 vehicles, up from 80. All 480 positions remained visible. Repeating
the reports, sending a single nearby fix and restarting the server each
left the pause in place.

We then reversed every route in the catalogue. An early build used the
last heading of each parked vehicle and gave all 80 the wrong direction.
The [updated server](../backend/src/fleet.ts) paused those 80 as well.
After the next moving fix all 480 had the right direction, including
after another restart. The two builds together accepted 1,520 reports
and identified 480 retries as duplicates.

We replayed the parked and moving snapshots in English and Nepali in
Chromium, Firefox and WebKit. Before the layout change, 60 of 480 vehicle
cards put the warning below the visible panel, all at 320 × 480. All 480
now show the warning, direction status and terminal names immediately.
On short phones, expand the panel to reach **Show full route**. In a
separate 432 observations across eight phone sizes, we checked the
warning, marker and estimates through a diversion, a delayed reading and
recovery on direct rides, connections and vehicle links.

### A parked phone at Ratna Park

Open **Ratna Park → Jamal** as a guest. An inbound B2 arriving at its
terminal should not be advertised for the return trip just because the
phone reports a heading of 0° when it stops. At `81af97b`, that reading
made the arriving bus appear on the departure list. A second bus that
started sharing while parked also appeared before it moved.

To reproduce this, pair three separate phones with the compiled live
service. Use Chromium's simulated locations with test callbacks for the
[mounted sender](../frontend/src/tracker/sender.ts). Compare the public
feed with six signed-out phone views: English and Nepali in Chromium,
Firefox and WebKit.

- A phone starting at zero speed waited for movement. A moving control
  with a genuine 0° heading appeared on the list.
- The inbound phone kept its 195° course through two stopped readings.
  The bus appeared for Jamal when it moved away at 15°. After a gap of
  more than 45 seconds between usable readings, the [sender test](../e2e/tracker.spec.ts)
  checks that a stopped phone waits for movement again.
- After moving north, a bus stopped 25 m beyond the pin still qualified
  within the 30 m boarding tolerance. At 40 m it cleared the list.
  All six views agreed at each of the four stages in both runs.

An Android 15 emulator supplied its own WebView location callbacks.
It reported 0° at zero speed. The guest saw no departure until the
emulator reported 12 knots northbound. Opening the vehicle showed
**Get off at Jamal**. Stopping sharing revoked the temporary sender.
These checks concern the phone's course. GPS alone cannot establish
whether a parked vehicle will run another service.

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

All 40 routes passed in both directions in each engine at both `d8facba`
and `98707a8`. For each build the operator checks covered 5,484 bilingual
stop rows and 216 route changes. All
240 reports were accepted and all 240 vehicle cards and boarding guides
matched the assigned route.

We also followed the [Nepali operator guide](devices.md#operator-guide-in-nepali)
at `98707a8`. In each engine we searched by a Nepali stop name, checked
both directions, added a vehicle and paired a separate 320 × 568 phone
view using Devanagari digits. The dashboard uses English. We matched all
18 English labels across these four cases:

| Operator screen | Route | Vehicle | Stop sharing |
| --- | --- | --- | --- |
| 320 × 568 | B12 towards Ratna Park | Bus | Offline |
| 390 × 844 | S6 towards Nagarkot | Minibus | Online |
| 800 × 640 | M6 towards Chabahil | Microbus | Online |
| 1280 × 800 | T1 towards Lagankhel | Tempo | Offline |

Across 12 registrations and 132 layout checks, the reading age appeared
below **Live** on the two narrow screens and under **Last fix** on the
other two. An initial stationary position sent nothing. The next two
simulated readings, at 18 km/h and then at rest, produced 24 authenticated
reports. The rider map showed the right terminal and next stop for each
vehicle in motion.

All 12 phones stopped watching location. In the six offline cases the
temporary sender still had access on the server. In the six online cases
the server revoked it. Both groups retained the last position. Disabling
the device in **Devices** removed that position and any remaining access.

### Which buses will pass New Baneshwor?

Choose **Plan trip → Where to? → Buddhanagar → New Baneshwor**. Look for
B12 towards Ratna Park or B15 towards Kalanki. Both boarding guides should
say **Next: Buddhanagar**. B1 also passes New Baneshwor but skips Buddhanagar.
Change the destination to **Babar Mahal** and B1 should appear alongside
the other two routes.

Six signed-out phone views tried this on the compiled live service in
English and Nepali, one of each in Chromium, Firefox and WebKit. At
`7cec333`, with the simulator off, 530 registered test devices sent
**7,329 authenticated reports** over 14 batches ten seconds apart. The test
client sampled the [pilot schedules](simulation.md) from midnight UTC
on 1 January 2026 and sent the positions with current timestamps.

1. Before the first report, both routes had boarding instructions and
   no times. The first batch gave five approaching B12s and three B15s.
2. For seven batches, displace all 13 B15 reports 0.05° north and
   withhold all 13 B12 reports. B15 lost its estimates first. After
   45 seconds without a fresh B12 reading, both lists were untimed.
3. Resume normal reporting. B12 **Test 0265** had turned at Banepa and now
   appeared. The first returning B15 reading alone restored no times.
   Ten seconds later, 11 of the 13 B15s had resumed predictions. Only
   **Test 0348** was still approaching New Baneshwor towards Buddhanagar.
   **Test 0388** had already passed. Of the two stationary buses, **Test
   0308** started moving at 100 seconds and joined the list. **Test 0028**
   resumed predictions at 130 seconds, elsewhere on the route.
4. All six views showed six B12s and two B15s. Opening B12 **Test 0465**
   or B15 **Test 0348** selected the matching vehicle on the map and
   kept both stops. Switching to Babar Mahal added five B1 departures.

All 252 departure and arrival pairs matched the expected Nepal times.
For a separate check on seven snapshots, build one connection between
each consecutive pair of stops still ahead of a fresh, on-route vehicle.
Scan by departure time, allowing riders to stay aboard or take four
minutes to change. Compare the earliest arrival at each useful number
of boardings with the [planner](../packages/transit/src/planner.ts).
When no complete trip has times, compare the shortest duration from the
catalogue, including changes and excluding unknown waits.

| Seconds | Fresh, on route | Timed pairs | Untimed pairs | Direct departures across pairs |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 530 | 6,429 | 30,243 | 13,336 |
| 20 | 517 | 6,050 | 30,622 | 12,722 |
| 60 | 504 | 5,027 | 31,645 | 10,430 |
| 80 | 517 | 6,018 | 30,654 | 12,806 |
| 90 | 528 | 6,352 | 30,320 | 13,237 |
| 100 | 529 | 6,366 | 30,306 | 13,371 |
| 130 | 530 | 6,259 | 30,413 | 13,146 |

The 256,704 stop-pair checks covered 89,048 individual direct departures
and 1,187,626 eligible vehicle markers before map layout. Among pairs with
a direct route, there were 562 cases where only a transfer had a complete estimate.

The earlier nine batches at `8b41314`, `d8facba` and `98707a8` used
4,679 authenticated reports per run. All 126 departure and arrival pairs
matched. At 80 seconds, the first returning B15 report restored predictions
immediately:

| Seconds | Fresh, on route | Timed pairs | Untimed pairs | Direct departures across pairs |
| ---: | ---: | ---: | ---: | ---: |
| 80 | 530 | 6,183 | 30,489 | 13,260 |

With the same first three snapshots, the 146,688 stop-pair checks covered 49,748 individual
direct departures and 669,719 eligible vehicle markers before map layout.
Among pairs with a direct route, there were 322 cases where only a transfer
had a complete estimate. A single bus can serve many pairs. Live GPS
supports forecasts only to the current terminal. A complete timetable
for every pair is a property of the repeating demo.

### New Baneshwor when a bus stops reporting

Two signed-out riders searched for `Naya Baneshwar` with the Android
keyboard, checked all six directions and chose **Where to?**. We used
an [Android 15 emulator](#android-15-emulator) with a guest profile and
eight vehicles on the compiled live service. We supplied **fictional
test bays** on B12 to check the instructions in each direction.

| Destination | Language | B12 sign | Test instructions |
| --- | --- | --- | --- |
| Buddhanagar | English | Ratna Park | Request stop, ask the conductor at bay D |
| Minbhawan | Nepali | बनेपा तीनदोबाटो | तोकिएको बिसौनी, नमुना बिसौनी ग |

In both directions, two B12 buses and one B15 could pick up the rider.
B1 skipped the destination. We withheld 17 reports from the first B12,
**Valley 31**, while **Where to board** was open. The guide kept the
correct sign, next stop and bay, and added **Check departures** or
**प्रस्थान समय फेरि हेर्नुहोस्।** Closing it returned focus to the vehicle.

In **Vehicles**, only **Valley 37** still offered boarding at New Baneshwor.
Selecting it moved the departure one minute later and kept both stops.
Valley 31 reappeared after passing New Baneshwor without a boarding
prompt. On Valley 37, the boarding instruction cleared after departure
and the alighting instruction cleared after the destination. **Back**
showed both routes without times once all three departures had passed.

We ran both journeys at `d8facba` and again at `98707a8`. Each pair
covered 814 authenticated reports in 106 public snapshots. The 112 API
requests from the phone included 108 Android feed reads and carried no
cookies. Reconstructing the synthetic trips from the road shapes and stop
waits gave a maximum difference under 0.48 mm along the route. [Actual
boarding points](network.md#where-to-board) still need operator confirmation.

### Switching vehicles on a planned ride

In the 530-vehicle demo, plan **New Baneshwor → Babar Mahal**. Open a
B12 towards Ratna Park, scroll to **Vehicles** and look for **Board at
New Baneshwor**. Vehicles you can board appear first, in departure order.
Choose another marked bus. Check the name, departure and map marker. The
card should still say **Get off at Babar Mahal**. A bus heading towards
Banepa Tindobato should open without either instruction. Repeat from
**Show full route** and by tapping an approaching bus on the map.

The example uses the return direction because more buses can still reach
New Baneshwor on that run. We sampled a full B12 circuit once per second
(8,956 instants) with the normal staggered reports and again with all
readings 45 seconds old. At each sample, five or six B12s could pick up
there towards Ratna Park. From Babar Mahal towards Banepa, only zero or
one could do so before turning around. Across both runs the 110,880
departures matched a calculation from the route shape, speed, dwell
times and spacing of the 13 buses to within 3.28 ms.

At `a89637e`, all 165 selections of another eligible vehicle lost both
stops. Repeats at `d8facba` and `98707a8` each used 288 authenticated reports across
B1, T1, M6 and S6. We tried both directions in English and Nepali in
Chromium, Firefox and WebKit. All 165 eligible selections kept the stops:
48 from the route list, 48 from a vehicle card's list, 48 through search
and 21 map markers with room for a separate button. The 96 wrong-direction
or already-passed vehicles opened without boarding instructions. On the
Android 15 emulator, switching between two B12s at Koteshwor retained
the change at Jagati and the onward action to Nagarkot in both languages.

For a timed trip via Tinkune, slow one B1 until it leaves only 186 seconds
to change to B4. The [browser test](../e2e/discovery.spec.ts) checks that
the earlier bus becomes an option only when the rider has the full four
minutes. It also checks that a B4 leaving too soon after the first leg
has no boarding prompt. In a separate replay of one demo and three live
snapshots, we reconstructed departures from each GPS fix up to the current
terminal. We compared 500,414 route and stop combinations with
[the vehicle list](../frontend/src/rider/approaches.ts) across both
directions on all 40 routes. There were 555,679 eligible departures across
those combinations, including 133,289 with a choice of vehicles.
Another 45,610 invalid selections returned no candidates.

Keep **Where to board** open while the departure passes or the GPS fix
ages beyond 45 seconds or five minutes. All 36 open guides kept the
original direction and next stop and prompted **Check departures**. Closing
returned focus to the card or, when the vehicle had disappeared, the route
heading. In 12 controls the time was still valid and the guide kept its
original button. In 18 more journeys, a vehicle could overtake another
or leave the list while a row had keyboard focus. Focus followed the
same vehicle, returning to **Vehicles** if its row disappeared.

### When only the first ride has a time

Try **Koteshwor → Nagarkot** with B12 buses approaching Koteshwor towards
Banepa Tindobato, no B9 departure and an S6 minibus that leaves Jagati
too early. The pilot itinerary uses B9 and S6. The B12s also reach Jagati.
Open **First ride to Jagati** to compare them. Its times and fares cover
only that ride. Check onward service before boarding. **Rides from here**
starts a new search from Jagati for the original destination.

Replaying the same four snapshots at `8b41314` gave 119,995 untimed trips
with changes. Of these, 99,402 had a departure to the first change,
39,472 had a departure on another line and 3,321 had departures only on
another line. To check independently, take each approaching vehicle at the
origin and read the stops ahead of it in its direction of travel. Keep it
if the first change is ahead. Across the four snapshots the count went
from 435,277 at `b552c7c` to **669,719 eligible markers** before layout,
an increase of 234,442. At `a89637e`, `d8facba` and `98707a8` the same check reproduced these
counts, including 508,267 individual first rides across the untimed trips.
The complete trip estimates stayed the same.

- Compare the [first-ride list](../frontend/src/rider/DirectRides.tsx)
  with a direct search to the change. At `b552c7c` the trip list omitted
  the vehicle names in 48 journeys across three browsers and both
  languages. At `8b41314` all 126 first-ride departures matched the
  direct searches. Selecting a vehicle kept the boarding stop, change
  and final destination. In 12 controls with no departures the button
  stayed hidden.
- Leave **Where to board** open while the B12 readings expire and resume.
  The list changes order underneath. The guide must stay on top and keep
  keyboard focus. Escape closes one dialog at a time. The [browser
  regression tests](../e2e/discovery.spec.ts) also cover a new direct
  service appearing during a search. Across 48 pairs of dismissals by
  mouse and touch, the next tap still worked. The two dialogs passed
  14 axe checks.
- On the Android 15 emulator, five synthetic devices sent 15 authenticated
  reports to a separate live server. The English and Nepali lists included
  two B12s and excluded vehicles going the other way or already past the
  stop. The English guide stayed open through 45 seconds of silence. The
  rider could pick a bus after reporting resumed. Starting from Jagati
  showed S6 immediately; that departure was too early for either B12.

For the first-time passenger check, use a fresh browser profile. Reusing
the test WebView after the [driver trial](#returning-to-a-ride-after-a-suggestion)
failed the check for zero cookies. After a forced restart, the WebView
could still send an old cookie to `/api/session`. The server confirmed
the user was signed out. The public map catalogue and vehicle feed
requests carried no cookies. With a fresh test profile, both session
checks confirmed a guest and all 19 API requests were cookie-free,
including 15 feed reads. We recorded only whether a cookie was present.
The same issue affected a short New Baneshwor check at `98707a8`. After
resetting the test profile before each direction, all 17 requests in the
two short checks were cookie-free.

### From three boarding stops to Nagarkot

In a separate 118-minute live-mode run at `8b41314`, three signed-out
phone browsers followed B12 to Jagati, then S6 to Nagarkot. Each opened
**Rides from here** four minutes after the synthetic B12 arrival. Only
the rider from Koteshwor saw the next ride immediately.

| Starting stop | Browser and language | Time between rides at Jagati | Additional wait for S6 to appear after opening the search |
| --- | --- | ---: | ---: |
| Koteshwor | Chromium, English | 267.01 s | 0 s |
| Sanga | WebKit, Nepali | 783.85 s | 201.6 s |
| New Baneshwor | Firefox, Nepali | 842.41 s | 257.7 s |

The compiled server had simulation disabled. Each of 530 synthetic
devices sent its own location every ten seconds. The run lasted
7,081.208 seconds: 375,770 authenticated reports and 709 full public snapshots.
An independent calculation from the road geometry and timetable matched
the reported distances within 1.228 mm. The three browsers made
3,709 feed reads. We checked 7,412 fixes for the two chosen vehicles
per journey, 54 next-stop checks and 35 phone captures. These are
consistency checks on simulated positions.

The six selected departures matched predictions reconstructed from the
public fixes. They differed from the sender's private timetable by up to
12.328 seconds late on B12 and 30.685 seconds early on S6. At a terminal
the sender waits 45 seconds. The live feed gives no scheduled release
time, so the planner uses a 12-second stop allowance. A departure to
Jagati alone cannot establish that an onward minibus will be available.

We repeated the run at `d8facba`. At Koteshwor the rider first selected
**Test 0025**, waited for a new public GPS report, then switched to
**Test 0065**. Both departure times matched the public fixes. The new
departure was 11 minutes 29 seconds earlier and kept the change
at Jagati. This journey crossed midnight in Nepal: the B12 card said
11:32 PM to 11:59 PM and the S6 card said 12:03 AM to 1:06 AM. All three
riders reached Nagarkot. Over 7,081.186 seconds the browsers made
3,708 feed reads. We compared 7,410 fixes, ran 54 next-stop checks
and inspected the dimensions and file integrity of 37 phone captures.

The same three journeys at `98707a8` took 7,081.196 seconds. The switch
again moved the departure 11 minutes 29 seconds earlier. The new search
at Jagati showed S6 immediately for the Koteshwor rider, after 201.6
seconds for the Sanga rider and after 257.8 seconds for the New Baneshwor
rider. The 375,770 authenticated reports, 709 full public snapshots,
3,708 feed reads, 7,410 selected fixes, 54 next-stop checks and 37 phone
captures matched the preceding run in count. The largest difference
from the independently reconstructed position was 1.203 mm (rounded).

The repeat at `7cec333` took 7,081.199 seconds. The slowest group of
530 GPS reports took 106 ms. All three riders reached Nagarkot, with
the same wait at Jagati to the nearest tenth of a second as at `98707a8`.
We matched 375,770 authenticated reports, 709 full public snapshots,
3,709 feed reads, 7,412 selected fixes, 54 next-stop checks and 37 phone
captures. The largest position difference was 1.228 mm (rounded).

### How close were the estimates?

We replayed the complete public snapshots from the Nagarkot runs at
`8b41314`, `d8facba`, `98707a8` and `7cec333`. Each had 16,205 rides between consecutive stops
across all 80 directions. To qualify, the five-minute observation before
departure and the arrival at the next stop both had to fall inside the
run. We calculated the two events independently from the synthetic
vehicle spacing, road distances, speeds and stops.

For each event, take the last complete snapshot available 300, 60 or
15 seconds beforehand. Give the rider calculation only that vehicle’s
public reading. Check departures against the stop board and the direct
ride, and arrivals against the vehicle’s upcoming stops. Keep missing
estimates separate: in each case the vehicle was still on its previous
run. The table shows `7cec333`. Errors are absolute differences in
milliseconds for available estimates. **Early** and **Late** count
events that happened more than five seconds before or after the estimate.

| Event | Look ahead | Available | Missing | Median (ms) | p95 (ms) | Worst (ms) | Early | Late |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Departure | 300 s | 12,829 | 3,376 | 0.33 | 7,448.93 | 32,689.55 | 561 | 276 |
| Departure | 60 s | 14,385 | 1,820 | 0.26 | 0.59 | 12,996.43 | 348 | 16 |
| Departure | 15 s | 16,205 | 0 | 0.28 | 9,546.40 | 14,152.09 | 0 | 1,626 |
| Arrival | 300 s | 14,475 | 1,730 | 0.33 | 5,654.35 | 32,959.49 | 572 | 203 |
| Arrival | 60 s | 16,205 | 0 | 0.27 | 606.29 | 22,411.52 | 415 | 137 |
| Arrival | 15 s | 16,205 | 0 | 0.25 | 0.52 | 0.71 | 0 | 0 |

Why did the departure error increase at 15 seconds? At one minute out,
the 1,820 terminal departures were still missing. At 15 seconds out, all
were visible. The vehicles waited 45 seconds at the terminal, but their
GPS reports gave no departure time. The live calculation allowed another
12 seconds from the last reading. Its estimate was early by three seconds
plus the age of the reading. All 1,626 departures more than five seconds
late at that point were at terminals. For the other 14,385 departures,
the vehicles were moving at a constant speed and the largest error was
under one millisecond.

**Can I still board when it says Due?** **Due** means less than 35 seconds
by the latest estimate. In these runs each device sent a report every
ten seconds. Five seconds after a vehicle had left, the board calculation
still listed about seven in ten departures as **Due**. At 15 seconds it
listed none of them. A phone can take longer to fetch a new snapshot.
Check the sign and wait for the vehicle to stop before boarding.

| Application | Still listed 5 seconds after departure | Share of 16,205 | Still listed after 15 seconds |
| --- | ---: | ---: | ---: |
| `8b41314` | 11,244 | 69.4% | 0 |
| `d8facba` | 11,289 | 69.7% | 0 |
| `98707a8` | 11,272 | 69.6% | 0 |
| `7cec333` | 11,206 | 69.2% | 0 |

These numbers measure the timing assumptions and reporting interval of
the synthetic fleet. Traffic, unscheduled stops, radio coverage and real
GPS noise require a separate
[field comparison](#compare-estimates-with-observed-trips).

### When a bus runs slowly or passes a stop

**A vehicle listed as Due can pass without stopping.** The GPS feed
reports movement. It cannot confirm that the driver opened the doors.
At a [request stop](network.md#give-riders-directions), follow the
operator's instructions and wait for the vehicle to stop.

At `98707a8` and `7cec333` we tested 86 approaches: one intermediate stop in each of
the 80 directions, plus B1, B12 and B15 both ways at New Baneshwor.
For each approach, start six synthetic devices at the same point, 31.25
to 40.25 seconds upstream at the catalogue speed. Vary the starting
distance across approaches to sample different points in the reporting
interval. Use live mode with 516 devices and no supplied departure times.

Five seconds after starting, compare the first departure estimates
with what the test vehicles went on to do. The usual stop took 12 seconds.

| Change from the usual trip | Actual departure compared with the estimate |
| --- | --- |
| None | Within one millisecond |
| Approach at half speed | 26.79–34.50 seconds late |
| Wait in traffic for 30 seconds on the way | 30 seconds late |
| Stop for four seconds | Eight seconds early |
| Stop for 42 seconds | 30 seconds late |
| Drive past without stopping | No boarding opportunity on any of the 86 approaches |

For the shorter stop the vehicles also left eight seconds before the
estimate made 15 seconds before departure. For the queue, the vehicles
were moving normally by then and the updated estimates matched again.

Repeat the same trips with more frequent GPS reports. At each observation
use only the last complete public snapshot received by then. Compare the
stop board, direct rides to the next stop and the vehicle's upcoming
stops. The three agreed in all 2,064 comparisons per run.

| GPS interval | Input | Still Due five seconds after leaving | Still Due five seconds after passing without stopping |
| --- | --- | ---: | ---: |
| 10 seconds | 4,934 authenticated reports, 13 snapshots | 292 of 430 | 60 of 86 |
| 5 seconds | 9,087 authenticated reports, 24 snapshots | 172 of 430 | 34 of 86 |

After 15 seconds none of the 516 vehicles was still offered at that
stop in either replay. Reconstructing their positions along the routes
from the test speeds and stop times gave a maximum difference of 1.13 mm
at `7cec333` and 1.11 mm at `98707a8`, rounded to the nearest 0.01 mm.
That measures agreement with the scripted motion. Real location errors,
network delays and the timing of a phone's own refreshes can all change
what a passenger sees.

**What stayed on the phone screen?** At New Baneshwor we also recorded
the direct ride lists in 12 phone layouts: Chromium, Firefox and WebKit,
English and Nepali, towards Buddhanagar and Minbhawan. These were signed-out
browser tabs on loopback, with elapsed time and normal five-second polling.
Ten devices sent GPS readings. In each direction one B12 and one B15
passed without stopping. Another B12 stopped for 12 seconds and another
B15 for four. Neither B1 served these destinations, and neither appeared
in the lists.

Open the tabs in four groups 1.25 seconds apart. Repeat with the English
and Nepali start times swapped. Each row counts **screen observations**
of the same eight eligible vehicles. Check **Due** / **आउँदै** five seconds
after each vehicle left or passed, then measure the time to final removal.

| Application | Start times | GPS interval | Reports | Feed reads | Still Due after passing | Still Due after leaving a stop | Longest delay |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `98707a8` | Original | 10 seconds | 70 | 165 | 21 of 24 | 15 of 24 | 12.79 s |
| `98707a8` | Swapped | 10 seconds | 70 | 165 | 24 of 24 | 15 of 24 | 12.78 s |
| `98707a8` | Original | 5 seconds | 130 | 165 | 21 of 24 | 12 of 24 | 10.67 s |
| `98707a8` | Swapped | 5 seconds | 130 | 165 | 23 of 24 | 12 of 24 | 10.82 s |
| `7cec333` | Original | 10 seconds | 70 | 165 | 21 of 24 | 15 of 24 | 12.81 s |
| `7cec333` | Swapped | 10 seconds | 70 | 165 | 24 of 24 | 15 of 24 | 12.79 s |
| `7cec333` | Original | 5 seconds | 130 | 165 | 21 of 24 | 12 of 24 | 10.67 s |
| `7cec333` | Swapped | 5 seconds | 130 | 165 | 22 of 24 | 12 of 24 | 10.81 s |

With ten-second reports, the B12 towards Minbhawan disappeared at its
estimated departure. A new poll brought a fix recorded at the stop
3.25 seconds before departure. The 12-second stop allowance started
from that fix, so the listing came back. In all three engines this
happened first in Nepali and then in English when we swapped start times.
At `98707a8` the row reappeared about half a second later and cleared
for good 8.75–8.78 seconds after departure. At `7cec333` it reappeared
255–534 ms after departure and cleared after 8.75–8.80 seconds.

The listing alone cannot tell you whether there is still time to board.
After 15 seconds no departed vehicle remained in these trials. A slower
connection or a different reporting interval can give a longer delay.

### A stopped bus and a retried reading

At New Baneshwor, three test B12 devices reported the same position, zero
speed and a course towards Buddhanagar. We used the compiled live server
and four signed-out Chromium tabs: the direct list and a selected ride
in English and Nepali. Each tab polled normally for about 108 seconds.

- **Bus 01** sent a new observation every five seconds. Each reading
  renewed the 12-second boarding estimate. The bus stayed **Due** /
  **आउँदै** throughout. This can also happen in a queue beside a stop.
- **Bus 02** sent one observation and eight identical retries, ten
  seconds apart. The server acknowledged each duplicate without changing
  the reading time. The listing and boarding instruction cleared after
  the first estimate expired. The card showed **Signal delayed** after
  the 45-second limit. A retry at 95 seconds returned HTTP 422. A fresh
  observation at 100 seconds restored the offer on the next poll.
- **Bus 03** first uploaded a position that was already 50 seconds old.
  The public feed included it. No departure appeared for that bus.

The devices made 25 accepted reports in addition to the retries. We
compared the displayed stops and offers against the original capture
times and checked each position against the B12 route.

| Application | Feed reads | Screen checks | Time until Bus 02 cleared |
| --- | ---: | ---: | ---: |
| `7cec333` | 88 | 84 | 12,004–12,006 ms |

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

The first replay at `d8facba` stopped after 444 observations when the
paused Firefox clock advanced before the page received a GPS response's
JSON. Holding back the twelfth reading reproduced the timeout in all
three engines. Waiting for the page to receive each reading before
advancing the clock let both the delayed and ordinary runs complete.
Each matched all 504 observations, including 360 GPS updates.
All rider text agreed between runs. At one WebKit sample the simulated
progress bar differed by 0.073 percentage points, equivalent to 150 ms
of travel. The bar [updates once a second](../frontend/src/rider/VehicleProgress.tsx).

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
Firefox, WebKit and Android WebView. We repeated all six browser cases
and both Android directions on each build below. [The client clock](../frontend/src/clock.ts)
kept advancing. The alighting stop stayed visible and the expired boarding
instruction stayed gone, even when the cached response arrived this late:

| Revision | Browser delay after departure | Android delay after departure |
| --- | ---: | ---: |
| `d8facba` | 317–372 ms | 402 and 413 ms |
| `98707a8` | 318–377 ms | 350 and 383 ms |
| `7cec333` | 315–375 ms | 387 and 391 ms |

A separate drive used the compiled Linux server with simulation off.
Six devices followed B1, B12 and B15 on **Babar Mahal ↔ New Baneshwor**,
one per route and direction. Start six signed-out phone views before
the first fix. Send a report per vehicle every five seconds, following
the published geometry and stopping for 12 seconds at each intermediate
stop. Compare each batch with the public feed after the one-second cache
expires. At `d8facba`, `98707a8` and `7cec333`, each drive took about 346 seconds.
In each run, 414 authenticated reports matched 69 public
snapshots. Each phone read the feed 70 times. All six kept the selected
vehicle and advanced the boarding, next stop and alighting information
in order without a reload. The same drive at `2c1a207` had two disagreements
between the B1 card and stop list.

### Changing at Maitighar with live reports

For a transfer in both directions, use the compiled service with the
simulator off and an empty fleet. Register one vehicle in each direction
on B15 and T1. Use four separate [device credentials](devices.md).
Follow the route shapes at 18 km/h for B15 and 14 km/h for T1. Stop for
12 seconds at each listed stop.

| Direction | Start of the drive | At Maitighar, seconds after start |
| --- | --- | ---: |
| B15 towards Kalanki | 30 seconds before Babar Mahal | Arrives 146.2 |
| T1 towards Lagankhel | 100 m from Ratna Park | Departs 465.1 |
| T1 towards Ratna Park | 30 seconds before Thapathali | Arrives 196.5 |
| B15 towards Tribhuvan Airport | 2,240 m from Kalanki | Departs 494.5 |

Open **Babar Mahal → Thapathali** or the reverse. Send positions every
five seconds from second 0 through 665. After each batch, allow one second
for the public feed cache to expire. In 134 public snapshots, the position,
heading, speed and direction matched all 536 authenticated reports.

Each trip allows more than four minutes to change. Open the first vehicle,
check its boarding guide and follow it to Maitighar. Choose **Rides from
here** on arrival, after the vehicle moves on, from the original trip list
or from the connecting route without a time. In the last two cases wait
four minutes after arrival to do this. The [new starting stop](#finding-the-next-ride-on-the-map)
should be Maitighar. Open the connecting vehicle, check its sign, then
follow the ride until it leaves the destination. All 13 signed-out journeys
completed without a page reload: 12 across Chromium, Firefox and WebKit
in both languages and directions, plus one in Nepali on the [Android
emulator](#android-15-emulator). The emulator followed B15 to Maitighar,
opened **यहाँबाट जाने सवारी · माइतीघर** and continued on T1 to Thapathali.
All 13 sessions were anonymous and no rider cookies were present at the
end. The emulator's loopback listener closed on disconnect.

At both `d8facba` and `98707a8`, the drive took 666.053 seconds. At
`7cec333` it took 666.054 seconds. The two scheduled changes allowed
298.0 and 318.9 seconds. All 13 riders reached
the second vehicle in each run. The maximum difference between the reported
and independently calculated distances along the route was under 0.5 mm.
This measures the replay calculation with synthetic coordinates.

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

### Retrying GPS at Ratna Park

Let the catalogue load, fail the first vehicle request and delay the
second. At Ratna Park, **B1 → Bhaktapur** should still open the list of
stops. The **Offline** button opens **Service information** even if
you’ve already dismissed the warning. After a successful response with
no vehicles, the stop should say **No estimates**.

In the first browser trial, every retry briefly hid all 15 directions
and showed **Simulation** while the request was still pending. The
36 focused route buttons lost focus. We repeated 72 retries in English
and Nepali in Chromium, Firefox and WebKit, at 360 × 592, 480 × 320
and 761 × 360. Each trial used a second 503 response followed by an
empty successful response. We advanced the browser clock and compared
the direction and destination against the catalogue at five points in
each trial. All 5,400 route rows matched after the fix. The warning
stayed visible unless dismissed, all 18 dismissals held through the
failed retry, and all 18 open dialogs kept the retry action available.

In 16 Android retries, we dismissed the notice, let the next request
start on the phone’s clock and tapped **Offline**. **Service information**
kept the explanation and retry button through the second failure. We
closed it, reopened it and tapped **Retry vehicle updates**. The compiled
demo returned all 530 vehicles. Across 96 views, the 1,440 route rows
matched the catalogue, including the destination and vehicle assignment
once times appeared. All 80 anonymous requests omitted cookies and
authorization. The smaller screen (320 × 499) also lost street data.
The larger screen (412 × 815) kept its street map. Both ran in English
and Nepali at four Android text settings from 100% to 200%.

### Short phones and screen cutouts

At `a89637e`, part of a boarding or alighting instruction or time fell
outside the panel in 150 of 384 openings. That included all 96 at
320 × 480. We measured each line of wrapped text separately. Repeating
the trips with the shorter header and the sheet sized to the available
space kept the sign, vehicle, both instructions and times visible on all
384 openings and 384 marker taps. This covered both languages, three
engines and both motion preferences, including 640 × 360 landscape.

On **Krishna Chowk (Sanga) → Spinal Injury Rehabilitation Centre**, open
the second B12 and rotate the phone. Test zoom, each layer, recentering,
search and all four tabs. The 72 rotation checks used 12 screen sizes.
In 80 safe-area views, Chromium emulated screen insets in both languages.
All the map controls remained reachable with updates paused. On the
shortest landscape maps the layer menu used two rows above the scale.
In 35 of 80 views the offline notice reduced the visible part of the
ride. Scroll the panel or dismiss the notice to see the remaining details.
After dismissal, each view showed the original marker and ride details.
The [offline test](../e2e/trips.spec.ts) includes the small menu and
cutout checks. The 252 additional views covered sign-in, operator
tabs, dialogs, accounts, the phone sender and the private suggestion
form. These CSS checks do not establish behaviour on a physical phone.

With the same snapshot and clock, the 36 [comparison views](#nepal-time-on-a-phone-set-to-another-region)
at `8b41314` and `d8facba` had matching text and stop caption positions
and hit tests. Of the 36 images, 25 matched exactly. The two landscape
screens in each engine changed: at 640 × 360 on M7 and 520 × 360 on
**Saved**, the navigation moved below the map, leaving more room for
the list. Each of the other five differences affected at most 87 pixels.
Repeating the comparison between `8b41314` and `98707a8`, 29 of 36 images
matched. The same six landscape views changed. The only other difference
was three pixels on the sign-in page in Chromium.

At `7cec333` the same comparison gave 29 matches. Outside the six
landscape views, Chromium differed by up to two RGB levels in five
pixels on the Tinkune label. The M7 landscape view also changed by
91 pixels within **सुरु गोंगबु**. Joining the prefix, space and name
into one text node reproduced that change on the older build. Splitting
them again restored the earlier pixels. The text width differed by 1/64
of a CSS pixel. The words, map targets and caption positions matched.

### Larger text on a phone

At New Baneshwor, enlarge the phone’s text without changing the screen
width. Check **Minibus → All**, the service indicator, language and
sign-in. On Android 15 at 200%, the original header pushed sign-in
off the screen. The length of `10em` stayed at 140 CSS pixels while
`10ch` grew from 88.3 to 176.6. The [header and filters](../frontend/src/rider/rider.css)
now use the available character width to decide when to wrap or hide
decorative elements.

Starting at New Baneshwor, tap **Minibus → All → Where to board → Close →
Where to?**. Expect **Direct (39)** with New Baneshwor still selected.
On Android WebView 124 the renderer exited at the last tap at 100%, 130%,
150% and 200% system text. Going straight to the planner missed the
failure. Switching only the stylesheet between two builds switched the
outcome. Removing the width condition on the panel handle alone kept the
page open. The handle now uses a grid: the grip moves left when the label
needs more space.

On the Android 15 emulator, five fresh profiles passed the shorter checks
(21 taps). Across eight complete rider sequences (104 taps), both languages
kept the starting stop, let us switch B12 buses without losing Babar Mahal
and opened onward rides from Chabahil. The [browser regression](../e2e/service.spec.ts)
also checks that the grip clears the label at 320 × 499. Recheck on a
physical phone with the crew’s browser before a trial.

On the 320 × 499 and 412 × 815 screens, we opened the planner, tapped
the arrow to return to the map, tapped the grip to expand the panel, then
tapped **Show map**. Across 80 panel views and 64 taps, the planner kept
New Baneshwor. All 56 visible labels fit between the grip and arrow, with
at least 8 and 2 CSS pixels of space respectively, rounded to the nearest
pixel. On the taller phone the collapsed panel shows just the grip and
arrow. The button still has the accessible name **Expand details**.

Across 312 Android views and 592 taps we checked the rider, map, sign-in
and fleet screens at 100%, 130%, 150% and 200% system text. We compared
240 screenshots with their recorded hashes. In 32 layer checks we zoomed
in and out, then hid and restored the vehicles, stops and routes. With
the same 530 positions held fixed, both the map pixels and the accessible
marker names returned to their starting values. Half of these checks
blocked the street data. All kept the OpenStreetMap credit.

The browser checks enlarged the affected text in Chromium, WebKit and
Firefox. We measured 17,628 rider layouts at 113 widths and 13 text
sizes, in English and Nepali, with and without operator controls.
The 1,200 pilot layouts used **Pilot routes** in place of **Simulation**.
We also checked 2,880 account and fleet layouts, including sign-in,
registering a vehicle, adding a device and opening a route.

For the map, open **Map layers** and check the controls, scale and
OpenStreetMap credit together. In 3,024 open layer menus, half without
street data, each switch stayed within the map. The cases included
screen cutouts, a dropped connection and an initial GPS failure. When
the full text will not fit, the switches use icons with the same
accessible names. Check the active colour again after a tap: Android
can keep the hover state after the finger lifts.

**Return from a connecting ride.** At 320 × 480 with doubled Nepali
text and no street data, plan Nagarkot → Pharping. Open the B9 leg
at Jagati and return. The B4 label at Koteshwor used to turn into an
icon because the map measured a hidden destination pin. It now measures
the pin again when the map or its controls resize. On Chunikhel
(Lalitpur) → Kamalpokhari, the edge of the Ratna Park caption overlapped
the recenter button by 0.125 CSS pixels in WebKit at 150%. Positioning
the caption by its left edge kept it clear of the button.

For five trips across the Valley we checked 1,080 views with the street
map and 1,080 without it. At double text size we opened 702 changes
in each set. With streets, 427 showed a stop name, 176 a route code,
92 an interchange icon and seven just the stop ring. All retained the
full accessible name. Two more sets of 176 views with screen cutouts
added 110 selections each. In all 1,624 selections we checked the bus
or other vehicle, both stops, direction and departure against the
reported positions. Returning to the map kept the same label or symbol.

### Phone departures and Valley coverage

An extra layout check used a fixed 530-unit snapshot. Set
browser geolocation to each stop and use **Nearest stop**. Wait for fonts
and compare the first departure with the visible panel, without scrolling.
Repeat at 320 × 568, 375 × 610, 320 × 611, 320 × 640, 390 × 700 and
390 × 844 in English and Nepali in Chromium, Firefox and WebKit.

All **6,912 boards** fit the selected title and first departure. The check
also measured each row as if it were first, since order changes with GPS.
Across 30,024 measurements the smallest gap under the details was 11.5 CSS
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
runs. The first four vehicles left Sankhu, Tinpiple, Kalanki and Ratna Park.
In the second run, tapping each moving marker again kept the selected
return. For all four vehicle types, the feed showed a reversal and a
45-second terminal wait. The boarding instruction cleared
228–678 ms after the scheduled departure. The card and stop list advanced
to the first stop after the terminal, and the rider's alighting stop
stayed visible. At `98707a8` we repeated all eight returns, starting at
Kalanki, Tinpiple, Matatirtha and Ratna Park. Boarding cleared
7–121 ms after the scheduled departure. At `7cec333` the first four left
Pipalmod, Ratna Park, Matatirtha and Baluwatar. All eight cleared boarding
6–127 ms after the scheduled departure. These checks used elapsed time
and the simulator's regular GPS updates.

### When the next GPS report runs late

At `81efd14`, a microbus leaving Gongabu for Balaju briefly appeared to
stop again. The card showed 17 km/h, then 0 km/h for 122 ms, then 17 km/h.
The last fix had come from the terminal. When the estimated position
reached its 15-second limit, the display fell back to that earlier fix
while waiting for the next response.

The [map and card](../frontend/src/map/motion.ts) now hold the estimate at
the limit. The time shown for the last report still uses the original
timestamp. [The browser test](../e2e/discovery.spec.ts) checks this at New
Baneshwor: the bus leaves, the distance holds steady and the next fix lets
it advance. **Get off at Shantinagar** remains visible throughout.

Replaying both directions for all four vehicle types, with a stationary
or moving fix in three browser engines, gave 48 controlled cases. Before
the change, progress jumped back by 42–89 m in every case. After the
change, none moved backwards, including after pausing and resuming motion.
The selected marker moved at most two CSS pixels as it reached the limit.

For a check with the clock running, open one moving vehicle of each type
in Chromium, Firefox, WebKit and Android WebView. Intercept the next
`/api/live` request and release it when the last fix is about 17 seconds
old. At `81efd14` all 16 delayed requests exposed a backwards jump. At
`d8facba` the requests started 5,021–5,078 ms after the first response;
at `98707a8` they started 5,021–5,085 ms after the first response. On
both builds all 16 progress bars reached the 15-second limit, held there
and advanced on the fresh reading. The selected vehicle and next stop
stayed the same.

Only simulated vehicles have a known timetable between readings. Real GPS
movement requires two confirmed positions. See [simulation](simulation.md)
for stale and offline behaviour.

Replaying each [155-minute drive](#following-every-route-in-live-mode)
through both display paths at ages of 15.001, 20, 30 and 45 seconds gave
1,973,720 checks per drive. The simulated marker held its 15-second
estimate without moving backwards. The live marker stayed at the reported
position. In each run, the held estimate was within 5 mm of the
synthetic schedule at the 15-second limit.

With a fixed feed and clock, compare 12 views at `81efd14` and `81af97b`
on three engines. Text, caption bounds and hit tests agreed in all 36
comparisons; 32 images matched exactly. In Chromium the S6 view differed
by 101 pixels, Nagarkot by 15 and sign-in by three. In WebKit the B1
view differed by two pixels at the right edge. Comparing `81af97b`
with itself gave 35 of 36 identical images and the same three-pixel
difference on sign-in.

### Nepal time on a phone set to another region

At `3591e2c`, the Nepali interface could show `午後11:59` and `午前0:02`
on a phone set to Japanese. The Linux Chromium and Chrome builds lacked
Nepali date formatting and fell back to the browser language. The
[formatter](../frontend/src/rider/language.tsx) requests `Asia/Kathmandu`,
a 12-hour clock and Devanagari digits. If Nepali formatting is unavailable,
it uses an English clock and translates AM and PM.

The [midnight test](../e2e/discovery.spec.ts) sets a 320 × 568 phone to
Japanese and Los Angeles time. A stationary B1 at Babar Mahal departs at
**११:५९ अपराह्न** and reaches New Baneshwor at **१२:०२ पूर्वाह्न**.
Switching back to English shows 11:59 PM and 12:02 AM on the same ride.

For a wider check, replay ten B1 fixes at different times, including noon
and midnight, under six language and time-zone settings. In Chromium 161,
Chrome 159, Firefox 162 and WebKit 27.2, all 240 rides showed Nepal time
in both languages on the map, in the list and on the vehicle card. All
7,200 times in the stop lists matched an independent calculation from the
route shape, speed, 12-second waits and Nepal's UTC+05:45 offset. The
measured time labels fit from 320 × 480 portrait to 640 × 360 landscape.

Comparing `3591e2c` and `81af97b` with a fixed feed, 32 of 36 full-viewport
screenshots matched exactly. The visible text changed only for six
Nepali times in Chromium. The Sankhu itinerary differed by 532 pixels
around the time labels. The other differences were 101 pixels on S6 in
Chromium and 2 pixels on the right edge of B1 in each of Firefox and
WebKit. Map caption sizes, positions and hit tests agreed across all
three engines.

The [paired phone test](../e2e/pairing.spec.ts) switches to Nepali on a
320 × 568 phone set to Japanese and Tokyo time. At `81af97b`, the expiry
used the Nepali clock but **Last accepted** used 24-hour time in all
four browser projects. Both Chromium runs also used Western digits. At
`7aff5c8` the driver sees seconds on the same Kathmandu clock as the
expiry. The test checks the exact time after the server accepts a reading
and checks it again in English after hiding the page stops sharing.

Comparing the same 36 rider and account views at `81af97b` and `b552c7c`
gave identical text, stop label positions and hit tests. Of the 36 images,
34 matched exactly. The two Chromium differences were 22 pixels at
Ratna Park and 15 at Nagarkot. From `b552c7c` to `8b41314` text and map
targets again matched in all 36 views. Only Chromium differed, by 14
pixels on S6 and three on the sign-in page. Repeating those views after
the [suggestion return change](#returning-to-a-ride-after-a-suggestion)
at `a89637e` gave the same text and map targets. Of the 36 images, 35
were identical and the S6 view in Chromium differed by 87 pixels.

### Reopening an old vehicle link

Select **Aakashdhara → Sankhu** and open the M6 microbus to Chabahil.
Keep that link through two terminal turns. When the vehicle returns to
Aakashdhara, the original ride is over. The card should show the current
direction and **Selected trip no longer active**. **Rides from here**
still offers B8 from Chabahil. To board the same microbus again, go back
and choose its new departure.

For an accelerated check, rebuild the simulated positions from the
[fixed schedule](simulation.md) and advance the feed in steps. Check the
card at selection, after departure, at the first turn, on returning,
after a reload, on the next run and after eight circuits. Across M6, B8,
T2, S6 and B15, both languages and three browser engines gave 30 trips.
At `ce1caf9`, the old link showed instructions for a later run in
120 of 210 observations. At `d8facba`, `98707a8` and `7cec333`, all 210 observations matched the
selected trip. The [regression test](../e2e/trips.spec.ts) also checks
that choosing the new departure works.

With the clock running normally, the M6 circuit took 1,444.2 seconds.
The card cleared the boarding instruction at Aakashdhara, then the
alighting instruction at Chabahil. The ride stayed closed through the
return, a reload and the next departure towards Kapan. Starting again
at Chabahil offered a B8. Going back twice returned to the completed
ride in Chromium, Firefox and WebKit. The vehicles and wait for the
first departure depend on when you start.

- At `7cec333` each browser received 303 GPS snapshots while following
  KTM 0064 on M6 and opening KTM 0256 on B8. On this repeat after the
  [interruption](#interrupted-drives), the longest gap between snapshots
  was 5.42 seconds. The oldest reading for the selected microbus was
  9.84 seconds old.
- At `98707a8` each browser received 294 GPS snapshots while following
  KTM 0464 on M6 and opening KTM 0176 on B8.
- At `d8facba` each browser received 306 GPS snapshots while following
  KTM 0024 on M6 and opening KTM 0416 on B8.

To check the distinction across the fleet, calculate each departure
from route length, stop order, speed, waits and vehicle spacing. Compare
the original departure with deliberate selections one and eight circuits
later. Sample before and after boarding and on either side of the terminal
turns. The 530 vehicles gave 11,076 possible boardings across 834
combinations of stop, route and direction. In this in-memory check, all 299,052
comparisons across nine snapshots per boarding distinguished the scheduled,
active and completed rides. Boarding and terminal arrival estimates
matched the calculation within 9 ms.

Only the demo has a known repeating timetable. Even its longest ride
ends within half a circuit of boarding. The [vehicle card](../frontend/src/rider/scheduled.ts)
uses the latest confirmed position's timestamp to distinguish later
circuits in the same direction. For real GPS, a late vehicle may still
be on its original run. Without a trip identifier, the app can detect a
reversal but cannot distinguish two runs in the same direction if it
missed the return trip.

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

Comparing `3591e2c` with `d2e0e15` on 12 screens per engine with the same snapshot,
28 of 36 full-viewport screenshots matched exactly. The only text added
was **यहाँबाट जाने सवारी** on the Sankhu itinerary. In two WebKit views
the updated map showed the complete आकाशधारा, गोंगबु and काभ्रेस्थली
labels. In Chromium the differences affected 5 pixels on the Koteshwor
trip, 87 pixels on S6, 12 pixels on B1, 3 pixels on the sign-in page
and 15 pixels on Nagarkot. WebKit differed by 2 pixels on the right edge
of the B1 map. Every checked caption on the updated map fit and responded
to a hit at its centre.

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
worked on each build below. Input traces showed no fling, suppressed
tap or context menu. From the swipe's `pointerup` to the next `pointerdown`:

- `d8facba`: 74–148 ms on the map and 289–341 ms on the panel.
- `98707a8`: 78–228 ms on the map and 271–340 ms on the panel.
- `7cec333`: 62–166 ms on the map and 286–343 ms on the panel.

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

To continue the journey, choose **Rides from here** beside Chabahil when
you're ready to board. Look for **Chabahil → Aakashdhara** and the M6
departures. Repeat from the B8 card and in Nepali (**यहाँबाट जाने सवारी**).
This starts a fresh search from the current time. If you try it before
reaching the change, you may see a departure earlier than your planned
arrival. Use the browser's Back action to return to the original trip.
Allow time to reach the right side of the road. The original plan allows
four minutes for a change, but a GPS report cannot tell whether the rider
caught the first bus.

For a controlled check, use [Babar Mahal → Thapathali](http://127.0.0.1:3000/plan?from=babar-mahal&to=thapathali)
and its reverse, with just one approaching vehicle on each leg. At
`d735313`, once the first vehicle left, **Back** correctly showed the trip
from the original stop without estimates. To see the live connection the
rider had to enter Maitighar as a new starting stop. In both languages and
all three engines, repeat from the arriving vehicle, the original plan
and the untimed route. All 36 selections opened the same vehicle and
departure as changing the starting stop by hand.

With GPS off, try **Shivapuri Park → Lele**. Tap **Maharajgunj** on the
map. B2 has another change at Jamal. The action on this untimed route
must start at Maharajgunj, the pin you tapped. After selecting it,
continue at Jamal and check B17 to Lele. Neither search should invent a
departure time. The [browser tests](../e2e/discovery.spec.ts) cover both
trips, a terminal turn, signal loss, keyboard activation and reloading.

One snapshot of 530 vehicles gave 37,640 transfer options with 62,634
changes across 61 different interchanges. For each interchange, open a
trip that uses it. Try **Rides from here** in the plan, then go back and
try it on the vehicle card. Across English and Nepali in three engines,
all 732 taps kept the destination and offered the expected next vehicle.
Every button measured at least 44 × 44 CSS pixels. The sample used eight
screen sizes. At `a89637e`, 189 of the 366 cards needed a scroll to show
the full button before boarding. With the [shorter header and automatic
scrolling](#short-phones-and-screen-cutouts), 0 of 366 required a manual
scroll, including the 320 × 480 and 568 × 320 views.
The 12 axe checks of the plan and card in Chromium found no violations.

In a separate moving demo, open the first ride on **Sankhu →
Aakashdhara**, visit **Sign in**, then return. Sign up from the same
card and check the vehicle and both stops. Continue from Chabahil,
reload the departures and open the second one. Visit **My account** and
return. All 12 checks across both directions, both languages and three
engines kept the chosen vehicles, stops and departure times.

For signal loss on the same trip, disconnect the browser after selecting
the first vehicle. All six phone views retained **Rides from here** when
the last fix passed 45 seconds. Three stayed offline past five minutes
until the marker disappeared. In each case, choosing Chabahil as the new
start showed the onward route without departure times. In this loopback
demo, the second departure appeared 21–76 ms after reconnecting at
`d8facba`, 21–53 ms after reconnecting at `98707a8` and 22–49 ms after
reconnecting at `7cec333`.
Opening it showed the correct boarding stop, destination and vehicle.
The page was already open; this test does not cover starting offline.

In the [standalone demo](windows.md#watch-a-bus), select **Routes →
Coverage → West → Pipalmod**, then **Where to? → All stops → Banepa
Tindobato**. Open each change, go **Back** and repeat in the reverse
direction. On a phone, use **Show map** if the list fills the screen.
At 320 × 568, 390 × 844 and 1440 × 900 in all three engines, these
18 trips showed 36 changes. Each opened a vehicle with the correct
boarding and alighting stops. Back kept the original trip endpoints.

The routes are fixed. Which change gets you there first depends on
current vehicle positions. For example:

- At `7cec333` all nine eastbound trips went through Kalanki and
  Maitighar. All nine return trips used B12 to Minbhawan, B15 to
  Kalanki and B19 to Pipalmod.
- At `98707a8` all nine eastbound trips used B19 to Kalanki, S2 to
  Bhrikutimandap and B12 to Banepa Tindobato. All nine return trips used
  B12 to Koteshwor and B4 to Kalanki before joining B19 to Pipalmod.
- At `b552c7c` and `d8facba` all nine eastbound trips used B19 to Kalanki,
  B15 to Maitighar and B12 to Banepa Tindobato. All nine return trips used
  B12 to Tinkune, B15 to Kalanki and B19 to Pipalmod.
- At `8b41314` all nine westbound trips changed at Babar Mahal and
  Kalanki. In an earlier run at `81af97b`, seven of the nine eastbound
  trips used B4 between Kalanki and Koteshwor.

### Allowing more time to change

Try five trips both ways: Pipalmod ↔ Banepa Tindobato, Shivapuri Park ↔
Lele, Pangrebas ↔ Imadol, Nagarkot ↔ Tokha and Baluwatar ↔ Lamatar. For
each leg, open the recommended ride, check the terminal and marker, then
advance the simulated feed past boarding and up to the change. Choose
**Rides from here** after four minutes in English and after eight and a
half minutes in Nepali. Keep the original destination through each change.

At `d8facba` and `98707a8`, this accelerated test used 726 snapshots reconstructed from the pilot
geometry, speeds, waits and spacing of 530 vehicles. A separate search
from stop to stop checked the earliest arrival at each new starting point.
Across three engines the 60 journeys covered 222 legs on 19 routes,
including 108 terminal arrivals and all four vehicle types. Selected
departure times matched the schedule within 1 ms. With four minutes at
each change, every trip matched its original arrival estimate. Waiting
longer added 10.5 to 23.4 minutes to these journeys, including the wait
for another vehicle. These are examples using the demo timetable.

### Crossing the Valley in elapsed time

Repeat these journeys with the compiled demo running at normal speed.
Use an anonymous tab for each direction, keep the page open and select
**Rides from here** four minutes after reaching each change. Check the
highlighted stop, progress text and vehicle marker between stops. Compare
each chosen departure with a separate calculation from the route shapes,
speeds, spacing and dwell times. A feed read can occur while the rider
is choosing a vehicle, so the number of readings for a selected vehicle
can be smaller than the number of requests.

| Application | Trips | Rides | Changes | Next stops checked | Feed reads | Selected readings |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `81af97b` | 4 | 12 | 8 | 138 | 6,436 | 6,431 |
| `b552c7c` | 6 | 25 | 19 | 156 | 9,114 | 9,106 |
| `98707a8` | 4 | 12 | 8 | 135 | 6,419 | 6,414 |
| `98707a8` | 6 | 25 | 19 | 156 | 9,199 | 9,191 |

At `81af97b`, Pipalmod → Banepa Tindobato used B19 to Kalanki, S2 to
Bhrikutimandap and B12 to Banepa. The return used B12 to Tinkune,
B15 to Kalanki and B19 to Pipalmod. Between Shivapuri Park and Lele
the riders used B16, B2 and B17, in reverse order coming back. The
four trips took 128–142 minutes each, including waits. Each matched
its original scheduled arrival.

At `b552c7c`, Pangrebas → Imadol took five rides, with changes at Sankhu,
Chabahil, Tribhuvan Airport and B & B Hospital. Nagarkot → Tokha used S6,
B9, B5 and M5. The return went through Suryabinayak. Baluwatar → Lamatar
started with a T2 tempo and continued on B18 and S3. These six trips took
85–161 minutes each, including waits. Each matched the simulated schedule
after starting a new search at every change.

Across those first two runs, 37 rides on 18 fixed routes covered all four vehicle
types. There were 27 changes and 294 next-stop checks. The longest delay
beyond the four minutes allowed for a change was 0.52 seconds. The largest
difference between a selected vehicle's reported distance along the route
and the separate calculation was **1.158 mm**. This measures agreement with
the simulation. Road traffic, walking between boarding areas and the
accuracy of actual GPS devices still need field checks.

We repeated all ten journeys at `98707a8`. The different start time
changed the connections. From Pipalmod the rider took B19 to Kalanki,
B15 to Maitighar and B12 to Banepa. The return used B12, B4 and B19
via Koteshwor and Kalanki. Shivapuri Park → Lele used B16, B2 and B17,
with M2 replacing B2 on the return. Pangrebas → Imadol still needed
five rides each way. From Nagarkot the rider changed at Jagati, Koteshwor
and Basundhara to reach Tokha. The trip from Baluwatar to Lamatar used
T2, B1, S1 and S3; the return used S3, B18 and T2.

All ten matched the originally planned arrival after 86–162 minutes,
including waits. These 37 rides on 19 fixed routes involved 27 changes
and 291 next-stop checks. The 15,605 selected readings differed from the
separate calculation by at most **1.131 mm** after rounding.

**How recent was the position?** For each selected ride we compared
the public snapshot time with the vehicle’s capture time. We also
measured the spacing of consecutive snapshots and of the GPS readings
they contained. Two snapshots can show the same reading. We excluded
the time spent choosing a different vehicle from both gap measurements.

| Application | Selected readings | Oldest reading | Longest gap between snapshots | Longest gap between GPS timestamps |
| --- | ---: | ---: | ---: | ---: |
| `98707a8` | 15,605 | 10,005 ms | 6,003 ms | 10,230 ms |

### Checking transfer labels

For a repeatable test, use a fixed GPS snapshot and wait for the fonts to
load. Compare the change names in the planner with the accessible names
on the map. Check that the centre of each label reaches its own button.
The [browser tests](../e2e/discovery.spec.ts) also try an empty feed: the
change should open the connecting route without inventing a boarding time.

- Across 948 rendered views in English and Nepali in the three engines,
  all 2,004 changes had a button. The labels and endpoint names matched
  between `d8facba` and `98707a8`. The sample included eight trips at 12
  sizes, eight with close stops at four sizes and ten difficult trips at
  three sizes. Of the last 468 changes, an earlier layout had room for
  424 buttons. Now 409 show a full name and 59 show the next line code.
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
- Try Lubhu → Changu Narayan at 320 × 611. With the older toolbar,
  Suryabinayak had a button but no visible caption. The repeat covered
  three crowded trips at four sizes in both languages and all three
  engines. The 240 change buttons showed 195 full names and 45 line codes.
- A separate placement model used the measured text widths and controls
  from each engine at 20 sizes in both languages. It tried 6,034 direct
  route options, 37,640 demo transfer options and 39,188 transfer options
  from a recorded live-mode snapshot. All 724,080 direct layouts and
  9,219,360 transfer layouts retained both endpoint targets. Each of
  15,569,640 changes had a button and caption; 79,643 used the next line
  code. The model shortened 139,911 endpoint captions. It counted
  244,146 instances where a caption overlapped the four-pixel area
  around a change marker. The change still had a separate labelled
  button. These calculations omit motion and are separate from the
  browser checks.

### Rider preferences and nearby alternatives

At `d8facba`, all four Nepali sign-ups returned to the trip in English.
We repeated the same journey in both languages at `b2ae1a9`, using phone
views in Chromium, WebKit and Firefox and a fresh Android 15 WebView
profile for each language. All eight kept the chosen language, S6
minibus, departure, boarding stop and destination after registration.
Reloading preserved the language. In six journeys with the earlier
website and the new server, the site omitted the language and new
accounts still defaulted to English.

For each test, save Nagarkot as a guest, choose Suryabinayak as the
destination and use **Find my nearest stop**. Choose Nagarkot from the
three alternatives, open the second S6 departure, save the route and
sign up. Check the first account response: saved stops and recent
searches should both be empty. Use **Saved → Copy to my account**.
Search for *Naya Baneshwar*, set Nagarkot as home and choose Minibus.
Sign in on a second browser. Both bookmarks, the recent stop, language,
home and vehicle type should be there. Clear recent stops there, then
reload and sign out on the first phone. Check that the guest bookmarks
remain and the account history has cleared.

The eight journeys at `b2ae1a9` made 95 public requests for the network,
map tiles and 47 GPS snapshots. All eight passed again at `98707a8`
with 94 public requests, including 46 GPS snapshots. None sent cookies
or referrers on these requests. The test position did not appear in
request URLs or bodies. Map tiles can still reveal the area in view.
At each revision we also checked 12 transfers between Sankhu and
Aakashdhara in both directions. Sign-up kept the first vehicle and
change at Chabahil. Opening account settings on the second ride and
returning preserved the selected vehicle, time and destination.
See the [registration test](../backend/test/accounts.test.ts) and
[browser journeys](../e2e/accounts.spec.ts).

When a guest opened `/inbox` at `b2ae1a9`, **explore the map** sent
them back to sign-in. We checked both languages, sign-in and sign-up,
in the same four browsers. At `98707a8` all 16 inbox cases led to the
public map. Across 48 guest checks starting from the inbox, operator
dashboard or a direct trip, both map links pointed to the same public
page. The trip retained both stops. No account writes occurred.

We then created eight accounts from the inbox. For each, sign out,
try the guest map, reopen the inbox and switch the sign-in page to the
other language. Signing in again should open the inbox in the account’s
saved language. All 16 visits checked for invitations. None requested
messages before **Read suggestions**.

We also compared 36 views on a fixed feed before and after each account
change. The visible text and positions of the map targets agreed in
every pair. After sign-up changed, 34 pairs of screenshots matched
exactly. After the inbox link changed, 32 pairs matched exactly. The
other four differed by 2–14 pixels, with a maximum colour channel
difference of two on a scale of 0–255.

We also [backed up](backup.md) a live database at `d8facba` and restored
it at `b2ae1a9`. One existing rider had never set any preferences; another
had chosen Nepali, Minibus, a home stop, two bookmarks and a recent stop.
Both profiles and their preference revisions survived. The server accepted
three new riders (Nepali, English and language omitted) and rejected eight
invalid forms, including attempts to set a role or import activity at
registration. After a second online backup, a preference change persisted
through restart. Restoring that backup recovered the five earlier profiles.
The original binary could still open a separate restoration of its own
backup. All databases stayed at schema 6.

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
two repeat the checks with the expanded fleet on 40 routes.

| Across 56 settled Chromium views | `2e45ac3` | `ab2c2ed` | `d8facba` | `98707a8` |
| --- | ---: | ---: | ---: | ---: |
| Target-size findings | 319 | 0 | 0 | 0 |
| Overlapping pairs | 569 | 0 | 0 | 0 |
| Obstructed centres | 139 | 0 | 0 | 0 |
| Stop buttons, excluding selected pins | 798 | 571 | 524 | 524 |
| Vehicle buttons | 368 | 370 | 380 | 381 |

The last two runs differed only on the 1280 × 720 home map: 25 versus
26 vehicle buttons. To check whether timing could account for this, we
replayed that view with 34 fixed reading ages from 0 to 1,000 ms added
to the same snapshot. Both builds showed 25 vehicles at 300 ms and 26
at 400 ms, when there was room for B17 KTM 0470. Names, positions and
centre hit tests matched at each of the 34 ages.

The transfer overview now gives priority to the change at Chabahil. Intermediate
stops appear after zooming. In 127 of 1,120 English Chromium route views,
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
with reduced motion. Across **9,309 map states** per run, there were no
obstructed centres, overlapping controls or lost selections at those
sample points. At `d8facba` we saw 30,510 animations and the selected
marker moved in 3,134 states. We saw 30,470 animations at `98707a8`
and 30,488 at `7cec333`. The selected marker moved in 3,137 states
in each run. The reduced-motion views had no animations.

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

Local checks at `d8facba`, `98707a8` and `7cec333` used a Pixel 7 profile, Android 15 x86-64, WebView
124.0.6367.219 and a 412 × 815 CSS pixel viewport. A temporary WebView
host opened the compiled demo over loopback with precise location granted
to that origin. The host is a test fixture; Aayo ships as a website.

- Followed four simulated departures with the normal Android clock in
  English and Nepali. The card and stop list advanced together before
  the next poll. Measured from the first GPS response, the page changed
  15.5–20.6 ms after the estimated wait at `d8facba`, 14.2–20.0 ms
  at `98707a8` and 16.9–22.6 ms at `7cec333`. With two separate authenticated
  B1 senders, the card kept New Baneshwor at zero metres for readings
  2.5 m past the pin at 21 km/h and 24 m past it at rest. At 48 m and
  18 km/h it cleared the alighting instruction and showed Shantinagar
  eastbound or Babar Mahal westbound.
- Opened the Koteshwor departure board and the two-leg Sankhu → Chabahil
  → Aakashdhara trip with the 530-unit demo.
- From **Kapan** to Sankhu, compared the current M6 departure with links for
  the same microbus one circuit earlier in English and eight circuits
  earlier in Nepali. Only the current departure offered boarding. On both
  old links the [completed ride](#reopening-an-old-vehicle-link) stayed
  closed through a reload. **Rides from here** opened B8 departures from
  Chabahil to Sankhu. After opening a bus and going back twice, the old
  card still showed the trip had ended.
- Compared Android's `uiautomator` button labels with WebView's accessibility
  tree in both languages. In one moving sample at `98707a8`, Android showed
  **After turnaround** for B8 KTM 0016 at Sankhu. The later WebView reading
  omitted it. We replayed the same 530-vehicle snapshot in both views at
  three points: 2.5 seconds before the turn, then 2.5 and 18 seconds after
  it. The bus went from **1 min · After turnaround** to **1 min** to **Due**,
  with the corresponding Nepali labels. All 24 itinerary buttons and
  36 boarding directions at New Baneshwor matched across the six comparisons.
  The M6 boarding action opened the Chabahil guide each time. At
  `7cec333` we also read WebView's labels immediately before and after
  each Android capture. The readings agreed for both moving trips and
  all six fixed snapshots. TalkBack pronunciation needs a listening test.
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
  Eight of the 15 swipes produced no move events at `d8facba`.
  Ten of the 15 swipes did so at `98707a8` and at `7cec333`. All 15 finished
  within 0.33 CSS pixels of the target. Enter collapsed the panel after all seven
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
- Sent an anonymous encrypted suggestion in Nepali to a test office.
  **Back to vehicle** restored the selected B1, its departure, both stops
  (Babar Mahal and New Baneshwor), focus and the map marker without a
  reload. Back returned to the plan. In a separate driver account the
  emulator received a note from a desktop passenger. The driver could
  read it after reloading; Home hid it. Reopened and deleted it.
- Used the [Android USB forwarding protocol](windows.md#try-the-demo-on-android-over-usb)
  with a fresh standalone Linux build. The emulator listened only on
  `127.0.0.1` at the demo's chosen port. Checked movement and Nagarkot in
  both languages, paired a new test bus and cancelled with GPS off. The
  Android listener disappeared after disconnecting. This exercised the
  protocol through DevTools, without a physical cable or Windows driver.

### Switching apps during a GPS update

Choose a B15 from Babar Mahal with a change at Maitighar for T1 to
Thapathali. Switch apps for longer than the five-second polling interval
while the operator withdraws the bus or the sender reports a diversion.
On return, **Checking GPS…** / **जीपीएस जाँच्दैछौँ…** should keep the
change available without showing the old boarding prompt or marker.
Wait for the result before choosing another departure.

At `7cec333`, the open page still offered the unavailable ride in
24 of 96 controlled returns and in all 36 interrupted polls. A request
started before leaving could finish after the rider returned. We now
cancel that request on hiding the page or losing connectivity.

The isolated build `wake35` showed no stale prompts in either set. The
132 additional checks included repeated interruptions, offline returns,
failed reads, open guides and riders already looking at the vehicle list.
Across these 264 cases we checked 600 frames on return. In 12 keyboard
checks, focus moved from the disappearing card to the route heading.
When service continued, focus returned to the card and Tab reached the
boarding guide. Scrolling or choosing another control took priority.

**Opening a link while the first GPS report downloads.** We held either
the route catalogue or the interface script, then switched apps or
disconnected. While the page was away, the B15 went off route or stopped
reporting. We tried four timings for the first response in each language
in Chromium, Firefox and WebKit. A cancellation in the rider screen alone
left the first request running before that screen opened. It offered the
old ride in 144 of 192 interrupted starts. The other 48 had already
received a response before the interruption.

Listening for interruptions from the start of the download cancelled all
144 pending requests. None of the 192 returns showed old boarding, a stale
next stop or the old marker while awaiting the new report. We also checked
96 uninterrupted starts. An uninterrupted request can still show its
original reading until the next poll.

**Switching back quickly.** With a GPS response less than two seconds
old, a trip that first appeared in the background could keep displaying
that one reading. The polling timer failed to start on all 24 quick returns
in an intermediate build. After subscribing to visibility changes, all
48 checks (24 quick returns and 24 visible starts) received the initial
reading and two more polls. The first poll reflected the changed service.

**Opening the same link on Android.** On an Android 15 emulator, we
pressed Home during eight delayed downloads. A gateway held either the
catalogue or the app script and the first GPS response. Earlier builds
showed obsolete boarding on all eight returns, and missed both polls
on four quick returns when the trip first appeared in the background.
We checked visibility in WebView itself: in a separate control, the
launcher had opened but the trip appeared just before WebView became
hidden. That view continued polling.

**A separate WebView exit.** With the Nepali B15 link, let the first GPS
reading finish, press Home, release the catalogue in the background and
return within a second. On WebView 124 the renderer exited on three of
three fresh profiles in one build and one of two in the next. It could
exit before the second GPS request. We kept these trials separate from
the polling results.

The two phone header rules use the width of a character to account for
Android text zoom. In a stylesheet comparison, replacing either threshold
alone with a fixed width still gave four exits in four trials. Replacing
both gave five successful returns but lost the adjustment for larger
text. Measuring the same two thresholds on the rider screen instead of
the page root gave four successful returns and retained text zoom. The
header, tabs and vehicle filters matched their earlier positions in all
18,828 [rider and pilot layouts](#larger-text-on-a-phone). These tests
identify a workaround on the emulator. They do not establish the cause
inside WebView.

With the new header, 14 fresh profiles completed the same return
(ten Nepali and four English). In a separate set of **16 quick returns**
we crossed both languages with both service changes and four system text
sizes (100%, 130%, 150% and 200%). Each trip first appeared while hidden.
When the rider returned, the first GPS response was less than two seconds
old. All four header controls remained available. The first poll showed
the withdrawal or diversion, the second poll ran on time and all 16 riders
switched to the eligible B15 without losing the change. This set used
120 authenticated reports and 48 GPS requests.

The [browser test](../e2e/discovery.spec.ts) covers the same timing in
both languages. It removes a New Baneshwor bus on the first poll and
restores it on the second, checking the boarding instruction each time.
It uses a simulated visibility change. Only the Android runs above
actually opened the launcher.

The repeat with four simulated devices on the compiled service used
90 authenticated reports and 28 GPS requests in 64 anonymous requests.
All eight pending reads were cancelled. We checked both initial frames
after each return and every change to the trip while the response was
delayed. No withdrawn ride reappeared. For the four quick returns, the
first reading was still fresh. Both subsequent polls ran, and the first
showed the service change. All 12 replacements kept Babar Mahal,
Maitighar and the onward journey to Thapathali. We calculated the
eligible replacement from the reported positions, route shapes and
four-minute minimum for the change.

**Returning to a trip already on screen.** We delayed one feed response by
4.5 seconds. For each build we used eight fresh WebView profiles,
both languages and both service changes. Four riders pressed Android
Home with automation disconnected. Four others sent a private suggestion
and returned to the vehicle. Each run used 60 authenticated reports.

| Application | Feed and other API activity | Old boarding prompt on return from Home | Home to updated warning |
| --- | --- | ---: | ---: |
| `7cec333` | 20 feed reads in 48 anonymous requests | 4 of 4 | 4.73–4.90 seconds |
| `wake3` (isolated build) | 19 feed reads in 47 anonymous requests | 0 of 4 | 4.69–4.72 seconds |
| `wake14` (isolated build) | 20 feed reads in 48 anonymous requests | 0 of 4 | 4.63–4.73 seconds |
| `wake33` (isolated build) | 19 feed reads in 47 anonymous requests | 0 of 4 | 4.63–4.71 seconds |

Both of the first two frames on each return from Home showed the old
prompt at `7cec333` and the GPS check in the repeat. No suggestion return
showed the old prompt. Each rider switched to the one other bus allowing
four minutes for the change. The driver and office each opened and deleted
two test notes while parked. We checked requests at the test gateway,
including while automation was disconnected. We compared rendering with
response completion on the phone's own clock. This test kept the app in
memory on loopback. Mobile network latency and process eviction can vary.

#### Finding a replacement

If the bus diverts, stops updating or disappears, **Other departures** /
**अरू सवारी हेर्नुहोस्** opens the vehicle list at the first eligible ride.
In this example one B15 allowed 270.9 seconds at Maitighar. The next
allowed only 203.9 seconds. Both could take a rider to Maitighar, but only
the first allowed four minutes to change to T1. The shortcut keeps the
same stops; **Rides from here** starts a new search from the change.

At `7cec333`, when a bus diverted or its signal was delayed, the button
to see all vehicles was out of view in 192 of 216 checks with a replacement.
After opening the list, the first eligible ride was partly hidden or
outside the panel in 166 of 216 checks.

We replayed the B15 reports in Chromium, Firefox and WebKit across nine
phone sizes in English and Nepali. Of 648 observations, 324 switches
through the new shortcut kept the direction, stops and destination. The
new departure matched the replacement's GPS reading and distance to
Babar Mahal. The action and first eligible ride were visible in every
case. In 324 controls we opened a vehicle without a planned ride or
removed all eligible replacements. None showed the shortcut.

**When a button moves during an update.** At 320 × 480, we left keyboard
focus on a control and changed the GPS response. In an early build,
60 of 144 updates lost focus or moved it to the wrong place. For example,
with the cursor on **Rides from here**, losing the bus moved the button
out of the vehicle card and left focus on the page body. We now check
which action was focused before the update. If the action survives, it
keeps focus. Otherwise the vehicle card or route heading takes its place.
All 144 changes and the next Tab press reached the expected targets in
both languages across the three engines.

**Keyboard travel on a short screen.** On B15 we followed 216 paths
through **Stops** and **Vehicles** with Tab and Shift+Tab, covering six
screen sizes, three engines and both languages. We repeated the paths
with a fresh signal, a diversion and a missing bus. In Firefox, 364
key presses left part of the control outside the panel, including 96
where even its centre was hidden. WebKit hid four centres. With the
panel scrolling just enough to show each keyboard target, all 6,264
key presses left the entire control visible within one CSS pixel,
and the centre of each control accepted a hit.

**Entering the list during a resize.** Open B1 at New Baneshwor on a
320 × 480 screen. As the first GPS report replaces **Checking GPS…**,
press Enter on **Vehicles**, then Tab to the first bus. When it departs,
its row moves below the other bus. An earlier build could keep shrinking
the panel after scrolling that row into view. Delaying the first reading
reproduced the clipping in eight of eight tests across four browser
projects. Cancel any resize already in progress when keyboard focus
enters a button or link. The regression checks at least 99% of the
focused row is visible before and after the departure.

**As a stop moves into the earlier stops list.** Leave focus on Babar
Mahal as the bus passes. Press Enter on **Show 9 earlier stops** to
find it again, or Tab to continue to Maitighar. Now withdraw the bus.
The whole route reappears, with Maitighar still focused and in view.
In an earlier build, 108 of 324 updates lost the intended target.
Another 58 cut off part of the focused control, including 48 hidden
centres. The first fix passed all 324 updates with reduced motion but
still clipped six controls by 9–10 pixels in WebKit with animations
enabled. At 320 × 480, clearing a GPS warning shrank the sheet after the
browser had scrolled the control into view.

The sheet now resizes immediately while a button or link has visible
keyboard focus. All 324 updates kept the expected target visible with
animations enabled and again with reduced motion. In the 54 cases where
the stop moved behind **Show earlier stops**, Enter reopened the full
list and Tab reached Tribhuvan Airport. We used 320 × 480, 390 × 844 and
480 × 320 in both languages.

**Reading a different stop.** Focus the card, then scroll to Kalanki.
Withdraw the bus and check the end of the list again. In 216 pairs we
compared a previously focused control with focus on the panel itself.
The earlier build hid Kalanki in 156 cases, including 140 where it was
still visible in the comparison. In 36 cases the route heading came
back into view. Keeping the row at the centre of the panel in place
fixed the jump. A partially hidden Babar Mahal button still shifted the
list by 45 pixels in all three browsers at 390 × 844 in Nepali. We now
check how much of the control remains visible before following it.
All 216 pairs then kept Kalanki in view with matching scroll positions.
When the previous control disappeared, focus returned to the panel
in 162 cases. In the other 54 it stayed on the same control. The next
Tab press showed the expected button in each case. We repeated the
comparison with animations enabled.

**Opening a trip link and scrolling.** A rider can scroll straight to
Teku or Kalanki without first selecting a button. In the earlier build
a GPS update pushed at least part of that row outside the panel in
30 of 216 phone views, with 18 centres hidden. A mouse wheel test on
narrow desktop windows hid Kalanki in eight of 108 cases. The largest
movement was 343 CSS pixels. The panel now keeps the row being read in
view even when the page body has focus. In the repeat, the whole row
stayed visible in all 216 views with reduced motion, 216 with animations
and 108 wheel tests. The largest shift was 11 pixels rounded up. Focus
stayed on the page body throughout.

We also opened the B15 link in Android WebView and swiped to Kalanki
before changing service. In both languages we withdrew and restored a
bus, then tested a diversion separately. Both the earlier and revised
builds kept Kalanki visible in all ten views at 412 × 815. On each build
we checked 38 authenticated reports against the route shapes, observed
15 anonymous feed reads and opened the Kalanki board with four taps.
The failure in the narrower browser views did not occur on this emulator.

### Returning to the map after Android Home

On each build, three signed-out riders selected a departure in the 530-vehicle demo.
We disconnected browser automation, pressed Android Home, left the
WebView for 9, 68 and 313 seconds respectively, then reopened it. The
same document and trip URL survived each time. Resource timing showed
no new feed requests while hidden. At `d8facba` one M7 request started 19 ms before
the page became hidden and finished 33 ms afterwards.

Each page started a fresh request within 3 ms of becoming visible at
`d8facba` and `7cec333`, and within 4 ms at `98707a8`. We checked the card, marker and
next stop against a separate calculation from the route shape, vehicle
speed, stops and elapsed time. The last column measures time from
visibility to the first matching view.

| Application | Away | Selected ride | Next stop on return | Matching view |
| --- | ---: | --- | --- | ---: |
| `d8facba` | 9 s | B12 · Bhadrakali → Banepa Tindobato | Bhadrakali | 0 ms |
| `d8facba` | 68 s | B14 · Lausi Ko Bot → Pharping | Taudaha | 222 ms |
| `d8facba` | 313 s | M7 · Lekhnath Sadak → Kavresthali | ढकालटार | 251 ms |
| `98707a8` | 9 s | S10 · Naya Bato → Bhatkepati | Naya Bato | 0 ms |
| `98707a8` | 68 s | M8 · Satungal → Matatirtha | Matatirtha | 224 ms |
| `98707a8` | 313 s | B13 · Bhumisthali → Sundarijal | सुन्दरीजल | 240 ms |
| `7cec333` | 9 s | S10 · Sundhara → Bhatkepati | Sundhara | 0 ms |
| `7cec333` | 68 s | B12 · Bhrikutimandap → Banepa Tindobato | Bhadrakali | 231 ms |
| `7cec333` | 313 s | B8 · Karkigaun → Sankhu | पुखुलाछी | 203 ms |

After 9 seconds, both instructions were still correct at the first
observation. After 68 seconds a delayed-signal warning appeared first.
After 313 seconds the old marker and card had expired. The Nepali view
recovered the same vehicle and alighting stop, for example KTM 0346 and
**ओर्लने बिसौनी सुन्दरीजल** on B13.

After both longer absences the old boarding instruction stayed hidden.
**Back** listed the vehicle on a later run. These are page events on
an emulator with a loopback connection. Android can discard a background
page; the test kept it in memory.

## Before a field trial

1. Confirm authorization to publish vehicle locations. Install an approved
   [operator catalogue](network.md#supply-an-operator-catalogue) and verify
   [boarding areas and transfers](network.md#check-a-boarding-area-in-the-field),
   fares and both directions. Explain to the crew when the location is
   public and how to stop sharing before the vehicle leaves service.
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
5. If the crew wants [private suggestions](suggestions.md), agree on a
   single recipient. With the vehicle parked, send a test note and check
   that only the enrolled browser can open it. Rehearse a change of driver,
   including disconnecting the old link and replacing the printed sign.
6. Rehearse a [restore](backup.md), check [retention](maintenance.md) and
   test with the intended phones, assistive technology and mobile networks.

### Compare estimates with observed trips

For a local example of how to collect journey times, [Thapa, Pradhananga
and Shrestha (2024)](https://www.nepjol.info/index.php/injet/article/view/66729)
timed buses in both directions between the airport and Narayan Gopal Chowk
and grouped morning trips by half-hour departure windows (pp. 177–178).
Their results cover that corridor and survey period.

For Aayo, use an observer with a synchronized clock. Pick a stop and a
fixed observation point upstream. When the vehicle reaches that point,
record its direction, next stop, age of the last report and the estimates
then visible. At the stop record the actual arrival and departure separately.

For example, choose **New Baneshwor → Buddhanagar**. Open an approaching
vehicle, then scroll from its card to **Stops → Estimated arrivals for
this vehicle**. Check the vehicle name and reading age again if the feed
updates while you are taking notes. Here is what one simulated B12 towards
Ratna Park showed:

| Event | Where to look | English | नेपाली |
| --- | --- | --- | --- |
| Arrives at New Baneshwor | **Stops** row for New Baneshwor | 1:58 AM | १:५८ पूर्वाह्न |
| Leaves New Baneshwor | **Departs** under **Board at New Baneshwor** | 1:59 AM | १:५९ पूर्वाह्न |
| Arrives at Buddhanagar | **Arrives** in the direct list or **Get off at Buddhanagar** on the card | 2:00 AM | २:०० पूर्वाह्न |

At `98707a8` we replayed four [public GPS snapshots](#when-a-bus-runs-slowly-or-passes-a-stop)
with just the six regular approaches to New Baneshwor. We checked B1, B12
and B15 in both directions, in English and Nepali, in Chromium, Firefox
and WebKit. All 144 selections matched the test timetable to the displayed
minute. The 12-second wait crossed a minute boundary in 48 selections,
including the example above. At `7cec333` all 144 selections matched
again. None of those waits crossed a minute boundary. These times
illustrate the labels only.

Compare times in Nepal time with the date, especially around midnight.
The rider's clock shows minutes. If a bus leaves at 08:02 against a
displayed departure of 08:04, record it as two displayed minutes early.
You cannot recover the seconds from those labels. Record
**Due** separately if there is no clock time. Count early departures
separately: even a small error can cost a rider the bus.

Record missing estimates, skipped stops and wrong directions too. Report
the number of observations, the fraction with an estimate, and median
and 95th-percentile absolute error for each direction and time window.
Keep notes about riders and drivers out of the measurements.
