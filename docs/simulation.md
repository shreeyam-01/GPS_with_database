# Rehearse service without GPS hardware

## Shared local service

`bun run local` builds the website and compiles two executables with Bun 1.5.0
(`bun compile`, ahead-of-time compilation enabled by default). Start an
existing build from the repository root with `./dist/aayo --practice`.
It serves [riders](http://127.0.0.1:31846/) and [operators](http://127.0.0.1:31846/admin)
on `127.0.0.1:31846`. Use that exact hostname. Keep the listener private.
Loopback on a separate phone points to that phone. You can exercise
[the sender](http://127.0.0.1:31846/tracker) in a second browser profile
on the same machine.

`PORT` and `PRACTICE_DIR` override the port and private data directory.
Practice ignores live-server host, database, catalogue and password settings.
Use a separate directory for each instance. Within `data/practice/`:

| File | Purpose |
| --- | --- |
| `operator-password` | Generated password for `admin`. Read it locally and keep it private. |
| `sender-key` | Derives a distinct token per managed device. Preserve this with the matching database. |
| `fleet.sqlite` | Accounts, fleet, worker setting, latest fixes, traffic and operator records. |

Use mode `0700` for the directory and `0600` for credentials on Unix.
Keep all three out of Git, web roots and shared logs. Stop the service
before copying the entire private directory, including SQLite sidecars.
A mismatched sender key stops startup. For a clean start, choose another
empty private directory. A practice database cannot be opened in the
ordinary demo or live mode. Sessions and unclaimed codes end on restart.

### Operator walkthrough

1. Sign in, open **Fleet overview**, then open anonymous rider windows
   in two browser profiles. Compare the same `ktm-` vehicle in both.
   Each rider refreshes every five seconds, so the ages can differ. Select
   **Live**, **Off route** or **Stale** to jump to the matching devices.
   Use the page selector above the rows or the arrows below them. The
   up arrow beside **Events** returns to the overview.
2. Under **Vehicles**, search for a vehicle on B20. Select **Simulate GPS**
   on a vehicle without a device. The worker sends a first report during
   the next ten-second cycle. **Set up GPS** instead provisions a phone or
   hardware sender. Never use a personal location as a test feed.
3. In **Devices**, edit the assignment or clear **Device enabled**. An edit
   that changes assignment or enabled state clears the previous fix.
   Re-enable the device to resume. **Pause simulation** stops all managed
   senders together. Estimates age out at 45 seconds; public positions
   disappear after five minutes. Other senders can still report.
4. For a handover, pair an authorized phone while parked. Claiming a code
   or rotating a token permanently disconnects that simulated sender.
   To restore simulation, unassign or delete that device, then use
   **Simulate GPS** on the vehicle. The dashboard shows recent weak fixes
   and implausible jumps. Check a device's last accepted time separately.

To inspect one route, search **Routes** for a stop or route code. Open
the route and select **Vehicles**. **Clear filters** clears the vehicle
search and status within that route. **Show all routes** restores the
whole fleet. The link back to the route restores the original stop
search, vehicle type and route row. If an edit hides a record from the
current list, use **Find device** or **Find vehicle** in the confirmation
to focus that exact record.

In an editor, **Back** or Escape at a confirmation returns to the field
or action that opened it. Check the draft before submitting again. For a
private suggestion invitation, **Back** from review keeps the draft and
returns to **Recipient username**. No invitation is sent until you choose
**Send invitation**.

The initial [48 routes and 210 stops](network.md#local-practice-corridors)
use the [historical sizing assumption](#why-530) below. All 530 vehicles
and 306 devices are ordinary editable registrations. The first launch
creates them once; subsequent starts preserve edits and deletions.

| Type | Registered | With GPS |
| --- | ---: | ---: |
| Bus | 266 | 156 |
| Minibus | 121 | 76 |
| Microbus | 110 | 67 |
| Tempo | 33 | 7 |

The server starts `dist/aayo-gps --managed` with a private input pipe.
It sends device credentials, assignment revisions, route IDs and any
usable last positions. The worker checks the loopback catalogue version
and posts to the same [telemetry API](devices.md#send-a-gps-fix) as hardware.
It has no operator session or database connection. An assignment edit
updates the roster while unchanged vehicles continue moving. The worker
exits on pipe closure; the server retries unexpected exits after five
seconds. The global pause setting survives restart.

Drivers integrate motion at most one second at a time, with acceleration,
braking, changing dwell times, congestion by location and direction, and
morning and evening peaks in Nepal time. Radios send in staggered groups,
occasionally missing a report or a series of reports. A delayed fix keeps
its capture time and a retry repeats the same sample. Position noise, weak
accuracy and rare jumps exercise the same filters as phone reports.
An absence over five minutes parks a vehicle at the last retained match
until reporting resumes. The simulation runs around the clock.

## In-process demo

From the repository root with Bun 1.5.0 and dependencies installed:

```sh
bun run demo
```

Open <http://127.0.0.1:3000/>. The **Simulation** badge identifies demo
mode. At Ratna Park select **Watch a bus**. The name follows the marker;
compare the moving arrow with the roads and watch the distance to the next
stop decrease. To find the same bus later, search its ID, e.g. `demo-0001`.
Swipe the details down for more map space or up to see the stop sequence.
Panning or zooming takes manual control. The crosshair recentres the vehicle
and resumes following it. **Show full route** shows both terminals.
Use **Sign in → Try demo operator → Simulated** to inspect the fleet. The
demo operator shortcut appears only when `ADMIN_PASSWORD` is unset or empty.
Keep this service on loopback, away from public proxies and tunnels.

## Why 530?

The World Bank's [*Gender and Public Transport, Kathmandu, Nepal* (2013),
Annex 9, pp. 54–55](https://documents1.worldbank.org/curated/en/558581468053931803/pdf/860850WP0Final0Box382164B000PUBLIC0.pdf#page=60)
cites a 2012 JICA estimate of **5,295** vehicles providing regular-route
service in Kathmandu Valley. Ten percent, rounded to the nearest vehicle,
is **530**. This is a historical reference for sizing a demo. A current
operating fleet count has yet to be verified.

There is uncertainty even within that source: the four JICA rows in Table
10.1 (large bus, minibus, microbus, tempo) sum to 5,305, and footnote 43
mentions a different ADB estimate. Taxis are listed separately. Aayo uses
the stated regular-route total and distributes the simulated vehicles across
the [pilot corridors](network.md) for coverage. The numbers by mode, trip
frequencies and operating hours are illustrative.

For an updated estimate, count distinct vehicles in regular service on
Valley routes over a stated period. For example, [Traffic Police Mirror
2024, PDF p. 94](https://traffic.nepalpolice.gov.np/media/filer_public/15/a6/15a6b50f-e8f9-4167-ba5a-867174ac9e96/traffic_police_mirror-_2024_final_for_website_without_sponser_dp110.pdf#page=94)
counts registrations across Bagmati Province. That chart cannot tell us
how many vehicles actually run local routes in Kathmandu Valley.

The separate 42-route demo uses this distribution:

| Vehicle type | Fixed pilot routes | Registered | GPS |
| --- | --- | ---: | ---: |
| Bus | B1–B21 | 265 | 152 |
| Minibus | S1–S10 | 125 | 79 |
| Microbus | M1–M9 | 114 | 68 |
| Tempo | T1–T2 | 26 | 8 |

Each unit stays on its assigned line. For example, `demo-0001` travels
between Ratna Park and Bhaktapur on B1. At the terminal it reverses
direction and serves the same stops in reverse order.

## Change the workload

After `bun run build` and `bun run build:server`, run **one** of these
commands at a time. Stop with Ctrl+C.

```sh
dist/aayo --demo
SIM_FLEET=600 SIM_GPS_PERCENT=100 SIM_GAPS=0 dist/aayo --demo
SIM_GPS_PERCENT=0 dist/aayo --demo
SIM_PROFILE=scheduled dist/aayo --demo
SIM_FLEET=0 DB_PATH=:memory: dist/aayo --demo
```

`SIM_FLEET` accepts 0–2,000 units. Use 0 to test an empty feed or to
provision a test device yourself. With an updated reference fleet of `N`,
set it to `round(N / 10)` within those bounds. [Browser tests and the
benchmark](performance.md) use a fixed, slightly heavier 600-unit workload.

By default demo accounts and operator-created records persist in
`data/demo.sqlite`. The simulator replaces its own `demo-` records and
issues fresh tokens on startup. `DB_PATH=:memory:` discards **all** demo
state on exit. Live mode ignores `SIM_FLEET`, starts no simulator and
refuses to open a demo database.

## What happens on the wire

1. At startup the simulator assigns units to routes round-robin and spaces
   them evenly in time on each line. With 530 units the bundled network
   has 13 on the first 26 routes and 12 on the remaining 16. A fleet smaller than
   the number of routes leaves the last routes unserved.
2. The default [road service](../backend/src/road-service.ts) assigns GPS
   to 100%, 60%, 35%, 80%, 0% and 55% of successive lines, repeating in
   catalogue order. `SIM_GPS_PERCENT` overrides each share (round up).
   It advances tracked units along the road in steps of at most a second.
   Nearby positions share a speed variation, with extra pressure near
   central Kathmandu around 09:00 and 17:30 NPT. Drivers vary in speed,
   accelerate, brake and wait roughly 8–18 s at stops or 32–67 s at ends.
   Each sender skips five consecutive ten-second slots per hour unless
   `SIM_GAPS=0`. These are illustrative assumptions. Service runs all night.
3. Each tracked unit posts to the same [authenticated telemetry endpoint](devices.md#send-a-gps-fix)
   as a physical device. Initial reports arrive in batches of up to 24.
   `/healthz` becomes ready after the first round succeeds. The scheduler
   then sends one of 50 groups every 200 ms, about 30 fixes/s at the default
   size. Busy ticks are skipped, and subsequent samples use the current
   time. Failed reports generate an aggregate warning at the end of a cycle.
   The [capacity driver](capacity.md#what-ran-inside-the-8-gib-limit)
   generates readings in its own client process and includes that
   process in the same resource budget as the live server. It also
   tests individually staggered reports. `bun run capacity:replay --receivers`
   [repeats the managed receiver faults](capacity.md#receiver-faults)
   with a fixed clock and checks each public fix against its acknowledgement.
4. `/api/live` returns accepted GPS readings. The default traffic profile
   follows [the same forecasting rules](service.md) as ordinary GPS through
   the next terminal. `SIM_PROFILE=scheduled` uses constant speeds, 12 s
   stops and 45 s turns, all vehicles equipped by default and no radio gaps.
   Only that test profile supplies departure timestamps and later cycles. Both
   lose predictions after 45 seconds or when off route.

### What moves on screen

The map keeps the street still until the selected vehicle nears an edge.
Only scheduled test symbols follow road vertices between reports using the known speed
and dwell. They stop at a terminal and await a new reading before turning
around. The map and progress bar advance at most 15 seconds from the last
fix. If the next update runs late, they hold that estimate while the fix
is fresh. If the feed fails or the fix is over 45 seconds old, the map
falls back to the last received fix. The reported age always refers to
that fix. The display calculation never supplies the ETA engine.

Try **Plan trip → Where to? → New Baneshwor → Babar Mahal**. Pick a
vehicle approaching Babar Mahal. After its estimated departure, **Board at
Babar Mahal** disappears. **Get off at New Baneshwor** stays until the
vehicle leaves that stop. B1 goes straight to New Baneshwor and continues
to Shantinagar. B12 and B15 call at Buddhanagar before New Baneshwor and
continue to Minbhawan. Even if the next GPS update takes a few seconds,
the card and the stop list advance together. **After turnaround** marks
a future run in the departure list.

For the default profile and actual GPS senders, a short transition connects **two received
positions**. Aayo skips animation after a gap over 20 seconds, a reversal,
an implausible jump or a detour. A crowded map can update a marker in place
to keep stop buttons usable. **Pause motion**, the **Simulation** or
**GPS feed** information panel and the device's reduced-motion setting
disable smooth transitions; data refreshes continue.

## Rehearse the compiled live server

From a clean checkout with the dependencies installed:

```sh
bun run build
bun run build:server
bun run smoke:live
bun run rehearse
```

The [smoke check](../tools/live-smoke.ts) exercises one vehicle, operator
and rider permissions, pairing and revocation. The [rehearsal](../tools/rehearse.ts)
then starts its own compiled **live** server. Its built-in simulator is off.
The client uses the pilot schedules to generate coordinates, like a set of
external GPS units. Both commands generate temporary credentials, connect
directly to `127.0.0.1` and use new databases under
`.artifacts/`. They ignore deployment settings and remove the run directory
on completion or a handled interrupt.

1. Start with an empty feed. Register 530 vehicles and 530 devices through
   the operator API, covering all 42 routes. Each device uses its own token.
2. Send an initial fix per vehicle, then six cycles of 50 groups at 200 ms
   intervals. At each cycle boundary check the compressed public snapshot
   against the accepted reports, including the assignment, time, position,
   speed and heading. Compare the matched direction and distance along the
   road with the test sender's schedule, allowing 5 cm for rounding. Check
   for fresh estimates and six direct services from Koteshwor to Tinkune.
   Each vehicle must move more than a metre from its initial position.
3. Take an [online backup](backup.md) after cycle three. Keep reporting.
   Restart on the original file, then restore the backup into a new one.
   Compare each recovered feed to its own saved readings. The old operator
   session must expire and all 530 senders must report again on each start.

Expect **4,770 accepted readings** in a successful run. This check runs over
local HTTP. Use a private [HTTPS deployment](deployment.md) to exercise
phones across devices. A field trial still needs permission, verified route
data and measurements from real hardware.

### Follow every vehicle to both terminals

For a longer check after the same build, keep the computer awake and run:

```sh
bun run rehearse --full
```

Allow **193 minutes** plus setup and recovery. This covers the longest
round trip in the pilot, B20, with a little time to spare. Leave the build
in place until the check finishes. Progress appears after the first cycle
and every five minutes. Ctrl+C interrupts the drive and removes its test
database. The command accepts no server address or database path.

The client sends 1,158 ten-second cycles. Every vehicle must turn at both
terminals and stop at each scheduled boarding point in each direction.
For example, a bus waiting halfway along its route counts once in each
direction, even if the receiver reports several times during the wait.
The terminal where a run ends counts as the start of the return trip.
Across the pilot, this gives **12,466 vehicle, stop and direction
combinations**. The backup runs three cycles before the end so its
positions are still visible on restoration. Expect **615,330 accepted
reports** including initial positions, restart and restore.

This is an elapsed-time check with ideal locations. Suspending the
computer or delaying a batch long enough to miss a stop can fail it.
The normal ten-second interval leaves only two seconds of margin
at a 12-second stop. If you see **Missing one or more scheduled stops**,
keep the log, check for pauses or heavy load and repeat the full drive
on an awake machine. A [completed round trip](verification.md#interrupted-drives)
alone does not prove the feed captured every stop.
See [matching on a bend](architecture.md#distinguishing-nearby-stretches-of-road)
for how the service handles less precise readings.

## Check the journeys

```sh
bun run test:journeys
```

This deterministic check fixes time at `2026-01-01T00:00:00Z` and calls the
fleet store directly. It compares all 43,472 ordered pairs of distinct pilot
stops with an independent earliest-arrival calculation over the continuous
vehicle schedules. Each predicted boarding and arrival must place the
assigned unit within one metre of the stop, and each change must allow at
least four minutes. The final arrival must be within 100 ms of the reference
to allow for GPS projection and rounding. It also checks every direct route
and vehicle against the schedule, including slower departures and return
trips. It verifies direction, departure order and each vehicle's position
at both stops. This checks consistency of the
model. Real ETA accuracy needs field observations. The separate
[live smoke test](../tools/live-smoke.ts) exercises the compiled HTTP server.
