# Rehearse service without GPS hardware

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

| Vehicle type | Fixed pilot routes | Simulated vehicles |
| --- | --- | ---: |
| Bus | B1–B19 | 253 |
| Minibus | S1–S10 | 130 |
| Microbus | M1–M9 | 121 |
| Tempo | T1–T2 | 26 |

Each unit stays on its assigned line. For example, `demo-0001` travels
between Ratna Park and Bhaktapur on B1. At the terminal it reverses
direction and serves the same stops in reverse order.

## Change the workload

After `bun run build` and `bun run build:server`, run **one** of these
commands at a time. Stop with Ctrl+C.

```sh
dist/aayo --demo
SIM_FLEET=600 dist/aayo --demo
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
   has 14 on the first ten routes and 13 on the remaining 30. A fleet smaller than
   the number of routes leaves the last routes unserved.
2. A unit follows the route polyline at the configured speed, waits 12 s
   at intermediate stops and changes direction during a 45 s terminal
   dwell. The simulation runs continuously, including at night. It does
   not model traffic signals, congestion, missed runs or driver breaks.
3. Each unit posts to the same [authenticated telemetry endpoint](devices.md#send-a-gps-fix)
   as a physical device. Initial reports arrive in batches of up to 24.
   `/healthz` becomes ready after the first round succeeds. The scheduler
   then sends one of 50 groups every 200 ms, about 53 fixes/s at the default
   size. Busy ticks are skipped, and subsequent samples use the current
   time. Failed reports generate an aggregate warning at the end of a cycle.
4. `/api/live` returns accepted GPS readings. While a simulated vehicle
   is stationary, the server can add its scheduled departure timestamp.
   A fresh simulated reading supports later cycles. Ordinary device
   readings only support forecasts through the current terminal. Both
   lose predictions after 45 seconds or when off route.

### What moves on screen

The map keeps the street still until the selected vehicle nears an edge.
Simulator symbols follow road vertices between reports using the known speed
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

For an actual GPS sender, a short transition connects **two received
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
   the operator API, covering all 40 routes. Each device uses its own token.
2. Send an initial fix per vehicle, then six cycles of 50 groups at 200 ms
   intervals. At each cycle boundary check the compressed public snapshot
   against the accepted reports, including the assignment, time, position,
   speed and heading. Compare the matched direction and distance along the
   road with the test sender's schedule, allowing 5 cm for rounding. Check
   for fresh estimates and four direct services from Koteshwor to Tinkune.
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

Allow **155 minutes** plus setup and recovery. This covers the longest
round trip in the pilot, S9, with a little time to spare. Leave the build
in place until the check finishes. Progress appears after the first cycle
and every five minutes. Ctrl+C interrupts the drive and removes its test
database. The command accepts no server address or database path.

The client sends 930 ten-second cycles. Every vehicle must turn at both
terminals and stop at each scheduled boarding point in each direction.
For example, a bus waiting halfway along its route counts once in each
direction, even if the receiver reports several times during the wait.
The terminal where a run ends counts as the start of the return trip.
Across the pilot, this gives **11,076 vehicle, stop and direction
combinations**. The backup runs three cycles before the end so its
positions are still visible on restoration. Expect **494,490 accepted
reports** including initial positions, restart and restore.

This is an elapsed-time check with ideal locations. Suspending the
computer or delaying a batch long enough to miss a stop can fail it.
See [matching on a bend](architecture.md#distinguishing-nearby-stretches-of-road)
for how the service handles less precise readings.

## Check the journeys

```sh
bun run test:journeys
```

This deterministic check fixes time at `2026-01-01T00:00:00Z` and calls the
fleet store directly. It compares all 36,672 ordered pairs of distinct pilot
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
