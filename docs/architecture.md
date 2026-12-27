# How Aayo works

A rider downloads the network and a small, changing list of vehicle positions.
The phone calculates nearby stops, departures and connections. A single Bun
process accepts device reports, maintains the fleet and serves the website.
The same [transit package](../packages/transit/src) defines geometry and units
on both sides.

See [web and API decisions](web-decisions.md) for the choice of SPA,
pre-rendered guides, TanStack Query, GPS transport and cross-language types.

## Where Go fits

**Keep the React web app and the Bun AOT server.** Go is an option for
a standalone GPS sender. In a [fixed-frame HTTP comparison](benchmarks/nginx.md#bun-and-go-serving-the-same-bytes),
Go used about 9–12 MiB less resident memory while Bun used 61–64% less
handler CPU across two sets of trials. Both handlers served the same
compressed bytes in each set. No equivalent full Go backend was benchmarked.
The [protocol comparison](capacity.md#gps-over-grpc-or-json) changed
how a Go client sent fixes to the same compiled Bun service.

| Component | Recommendation | Reason |
| --- | --- | --- |
| Rider and operator UI | Keep React and the shared TypeScript transit code. | The browser already plans trips offline. [Smaller updates and less map work](capacity.md#refreshing-a-visible-map) improved rendering. |
| Live server | Keep Hono, the private gRPC listener and one SQLite writer in Bun. | The [CPU split](capacity.md#what-ran-inside-the-8-gib-limit) and [link tests](capacity.md#limiting-outbound-traffic) point to proxy work and outbound traffic first. A second writer would complicate assignment changes and retries. |
| Practice and simulation | Keep the Bun worker. | It shares the route geometry and movement model. A live deployment runs without the simulator. |
| New managed tracker | Try Go on a programmable Linux unit if memory is tight. Use the device's supported SDK on other hardware. | The [sender tests](capacity.md#bun-and-go-gps-senders) separate memory use, traffic and reconnect time. Choose the transport by measuring the radio. |
| Driver phone | Keep the paired browser sender for foreground use. For a future native app, start with the platform's location and credential APIs. | Background location, permission changes and battery use need physical Android or iOS tests. The [GPS schema](../backend/src/telemetry.proto) works across languages. |

Revisit the server choice if a [trial on the intended host](capacity.md#checks-on-the-intended-host)
finds the Bun process limiting throughput or delaying fixes. Compare the
affected path with the same TLS, logging, validation, SQLite transactions
and rider work. A faster upload client alone cannot predict that result.

## Deployment and boundaries

```mermaid
flowchart TB
  Rider["Rider browser<br/>Map and trip planner"] -->|Public reads, optional account| TLS
  Admin["Operator browser<br/>Fleet dashboard"] -->|Session cookie| TLS
  Phone["Mounted phone"] -->|Paired sender token| TLS
  Device["Managed GPS unit or gateway"] -->|Client certificate + device token| GPS
  subgraph Host["Linux host"]
    subgraph Proxy["One nginx service"]
      TLS["Rider HTTPS · 443"]
      GPS["Fleet mTLS · 8443"]
    end
    TLS -->|Loopback| API["Bun AOT · Hono"]
    GPS -->|JSON or optional gRPC on separate loopback ports| API
    Web["Vite build<br/>UI, fonts and street layers"] -->|Load at boot| API
    Routes["Bundled pilot or NETWORK_PATH"] -->|Validate and index| API
    API <-->|Transactions| DB[("SQLite + WAL")]
    API -->|Mode and cleanup| Health["GET /healthz"]
  end
```

The diagram shows [live mode with hardware mTLS](deployment.md#mutual-tls-for-gps-hardware).
Use [one nginx service for both sites](deployment.md#nginx-for-both-sites).
The [earlier rider comparison](benchmarks/iterations.md#rider-https) kept
Caddy on GPS to isolate rider HTTPS costs. Moving [GPS to nginx](benchmarks/nginx.md#change-the-gps-proxy)
reduced peak group memory by 21% with 2,000 streams and 29–33% with 10,000.
Allow one upstream socket per stream. On [individual connections](benchmarks/nginx.md#individual-connections)
nginx sent 35 more bytes per GPS exchange. Caddy can serve both sites
where certificate automation or tracker data use takes priority.
The optional GPS port and the main port share the same validator, writer
and database. The proxy verifies the fleet certificate; the hardware port
accepts only device tokens and the rider port only paired sender tokens
for GPS uploads. Without `GPS_MTLS_PORT`, both credentials work on the
main HTTPS site. The optional [gRPC listener](../backend/src/gps-rpc.ts)
requires the hardware port. It decodes [Protobuf](../backend/src/telemetry.proto)
and converts the capture timestamp to the same UTC form used by JSON.
Both use [one writer](../backend/src/telemetry.ts); a stream retains
credentials but never caches the assignment. Every fix checks the current
token and device state under the SQLite write lock. The server sends a
receipt only after a result is available. Rejected accuracy and jump
readings return a reason without moving the map.

The [local demo](simulation.md)
uses plain HTTP on loopback, a separate database and an in-process simulator
that sends real HTTP requests. A live server never starts the simulator.
The [shared local service](simulation.md#shared-local-service) instead
supervises an independent Bun executable. Its `demo: false` keeps operator
authentication and editable devices enabled, while `simulation: true`
identifies the practice feed. `source` describes the catalogue. A live GPS
report can still refer to an illustrative route.

The Bun workspace contains three packages:

- `@aayo/server` uses [Bun.serve and Hono](../backend/src/main.ts) for one
  origin, `bun:sqlite` for storage and Zod for the wire formats. It performs
  the map matching once per report, so readers share the result.
- `@aayo/web` uses [TanStack Router](../frontend/src/main.tsx) for map, route,
  saved and trip URLs. Account, operator and tracker screens load on demand.
  TanStack Query owns remote data, refreshes, cancellation and pending
  preference changes. TanStack Table sorts and pages the filtered fleet.
  Tailwind and component CSS handle the phone sheet and desktop side panel.
- `@aayo/transit` exports [types](../packages/transit/src/types.ts),
  [geometry](../packages/transit/src/geometry.ts), [departures](../packages/transit/src/arrivals.ts)
  and [planning](../packages/transit/src/planner.ts). The server imports
  `@aayo/transit/network` separately. The browser receives the active catalogue
  over HTTP so an operator can replace the pilot without a client rebuild.

## One GPS report

The diagram follows [JSON over HTTPS](devices.md#send-a-gps-fix).
A [native tracker](devices.md#grpc-for-a-native-tracker) can instead send
a Protobuf `Fix` on `Track` and receive a timestamped `Receipt`. The
storage and rider steps are identical.

```mermaid
sequenceDiagram
  participant D as Assigned device
  participant H as Hono
  participant F as Fleet store
  participant S as SQLite
  participant R as Rider browser
  D->>H: POST /api/telemetry with Bearer token
  H->>H: Check JSON and bounds, record receipt time
  H->>F: Queue reading with its own credential and optional revision
  Note over F,S: Up to 64 ready reports share one write transaction
  F->>S: Check capture time, read assignment and latest fix under lock
  alt Disabled, unassigned, out of order or too frequent
    F->>S: Roll back this report
    F-->>H: Reject report
    H-->>D: 401, 409 or 429
  else Exact retry of latest fix
    F->>S: Leave the original fix unchanged
    H-->>D: 202 duplicate
  else Poor accuracy or implausible jump
    F->>S: Keep the last accepted fix
    H-->>D: 422 rejected
  else New fix
    F->>F: Project onto assigned route and infer direction
    F->>S: Update eligible traffic and replace device fix
    S-->>F: Commit succeeded for the group
    H-->>D: 202 accepted
  end
  par Catalogue
    R->>H: GET /api/network
    H-->>R: Stops, routes, mode, source and version
  and First GPS snapshot
    R->>H: GET /api/live
    H-->>R: Shared snapshot with networkVersion
  end
  R->>R: Match versions before calculating predictions
  loop Visible rider page, every 5 seconds
    R->>H: GET /api/live with last cursor when available
    H-->>R: Changed rows or a full snapshot
    R->>R: Restore fleet, check version, age fixes and update predictions
  end
```

The JSON upload uses ISO 8601 capture time. gRPC uses Unix milliseconds.
Both have separate latitude and longitude fields. Rider snapshots use
Unix milliseconds and WGS84 `[longitude, latitude]`. Speeds are km/h, headings are degrees
clockwise from north, and distances are metres. The interface displays Nepal
time (`Asia/Kathmandu`, UTC+05:45).

The server resolves the vehicle and route from the enabled device. It checks
the assignment, reading order and minimum reporting interval under one write
lock. Identical retries retain their original age. Weak or physically
implausible positions are rejected before matching. Device IDs, token hashes,
receipt timestamps and administrative events stay out of the public feed.
The [fleet store](../backend/src/fleet.ts) records both the original position
and its distance along the assigned shape.

### Public reads

| Path | Response | Use |
| --- | --- | --- |
| `GET /api/network` | `Network`: `routes`, `stops`, `source`, `demo`, `version`, optional `simulation` and `pairingOnly` | Load once, build an index and revalidate when service changes. `pairingOnly` hides long-term credentials on the phone sender. |
| `GET /api/live` | Default `Snapshot`: `time`, `networkVersion`, `vehicles` | Replace the previous snapshot. An empty list is valid. `Aayo-Full` negotiates a [compact full response](#caching-and-drawing); `Aayo-Base` permits an update. |
| `GET /api/services` | Registered vehicles by route, public name and GPS status | Distinguish registration, equipment and a current signal. |
| `GET /valley.json`, `GET /streets.json` | WGS84 paths and labels | Download the [street databases](geography.md) for reuse. |
| `GET /assets/valley-<hash>.json`, `GET /assets/streets-<hash>.json` | Overview and detail indexes | Draw the major roads, land and water; look up labels and road tiles for the current view. |
| `GET /assets/local-<hash>.json`, `GET /assets/detail-<hash>.json` | Encoded paths | Load the whole roads in each group as the rider pans and zooms. The indexes supply the URLs. |
| `GET /assets/walk-<hash>.json` | Pedestrian graph tiles | Compute [walking paths](geography.md#walking-paths) on the rider's device. |
| `GET /healthz` | `status` and, on success, `mode` | Check [readiness](maintenance.md), independently of vehicle freshness. |

Each vehicle includes public `id`, `name`, `routeId`, `point`, `recordedAt`,
`speed`, `heading`, `distance`, `direction`, `offRoute` and `simulated`.
`distance` is the offset from the first vertex even when `direction` is `-1`.
`1` follows the listed stop order; `-1` follows the reverse order. When
`offRoute` is true, the projection and direction are provisional. Omit
that vehicle from departure boards and trip estimates. A stopped simulator
unit may include `departAt`. Inspect real response shapes locally
with `curl -fsS http://127.0.0.1:3000/api/network` and
`curl -fsS http://127.0.0.1:3000/api/live`.

As in [GTFS Realtime vehicle positions](https://gtfs.org/documentation/realtime/feed-entities/vehicle-positions/),
the time the device took a reading (`recordedAt`) is separate from the
time the server assembled the feed (`time`). A fresh response can contain
an old fix. Aayo uses its own JSON protocol; a GTFS consumer would need an
adapter and a mapping to the operator's trips.

## From positions to a trip

Riders can start with either end of the journey. [OneBusAway](https://developer.onebusaway.org/api/where/methods/arrivals-and-departures-for-stop/)
groups arrivals and departures by stop. [Transit](https://help.transitapp.com/article/94-plan-a-trip-from-a-to-b)
lets a rider enter the destination first. In Aayo, selecting a stop in
search opens its departure board. **Directions** beside it sets the
destination. Only a stop chosen by the rider supplies a starting point
for that action. Browsing the default board, including opening a route
and returning, leaves the origin open. In the 42-route pilot, choosing New Baneshwor
first gives 56 possible boarding stops for a direct ride. Choosing Babar
Mahal then narrows the list to five routes. Both steps work from the
catalogue even before any vehicle reports a position.

```mermaid
flowchart TD
  Start["Network and latest snapshot"] --> Version{"Versions agree?"}
  Version -->|No| Reload["Refresh catalogue and withhold mismatched positions"]
  Version -->|Yes| Age{"Age and route match"}
  Age -->|Over 5 min| Gone["Remove from public results"]
  Age -->|Over 45 s or off route| Last["Show signal status, suppress predictions"]
  Age -->|Fresh and on route| Times["Forecast arrival and departure at each stop"]
  Times --> Board["Index departures by stop and direction"]
  Start --> Both["Find every line serving both stops"]
  Both --> Direct["Show each direct route, including untimed options"]
  Board -->|Boarding direction only| Direct
  Board --> Pick["Select feasible rides and advance one boarding"]
  Pick -->|Better arrival at another stop| Next["Allow 4 min to transfer at that stop"]
  Next --> Pick
  Pick -->|Search complete| Found{"Timed path to destination?"}
  Found -->|Yes| Trip["Compare arrival times and fewer changes"]
  Found -->|No| Static["Search route geometry with nominal times and no waits"]
  Static -->|Trip with changes| First["Find every direct line to the first change"]
  Board --> First
  First -->|Departures available| Partial["Show first rides separately, with no onward estimate"]
```

1. **Match.** The index accumulates distances in a local plane at 27.7° N.
   The [matcher](../packages/transit/src/geometry.ts) starts with the closest
   segment on the assigned route. At a shared vertex, prefer the segment
   aligned with the heading. More than 60 m from the line
   [pauses predictions](#returning-from-a-diversion).
   On a bend, the [previous fix](#distinguishing-nearby-stretches-of-road)
   can help choose between nearby segments. The feed retains the reported
   coordinates. A changed route shape triggers a new match on startup.
2. **Forecast.** Use [recent directed section speeds](service.md#traffic-and-retention)
   when available. Otherwise the nominal speed is the catalogue speed. With an observed
   speed of at least 3 km/h, use `0.75 × nominal + 0.25 × min(observed, 2 × nominal)`.
   Travel time is `metres × 3600 / speed` milliseconds. Add a 12 s dwell at
   intermediate stops. Arrival on the vehicle timeline and the last boarding
   time on the stop board differ by the dwell. For GPS, proximity within
   30 m below 3 km/h or 5 m at 3 km/h and above approximates presence at a
   stop. The [forecast](../packages/transit/src/arrivals.ts) supplies the
   next stop for both the vehicle card and the stop list. A reading just
   past that stop can still qualify. In that case the remaining distance
   reads zero until the forecast advances. A GPS reading does not tell us
   whether the doors opened. The same calculation applies to fixed and
   request stops. See [slower trips and skipped stops](verification.md#when-a-bus-runs-slowly-or-passes-a-stop).
3. **Handle terminals.** A GPS fix predicts only as far as the current
   terminal. A terminal board can show an inbound vehicle with **Departure
   unconfirmed**. Only the scheduled test profile has a known 45 s turn and repeat interval.
   The board represents one cycle per unit and computes later departures
   on demand. A rider viewing a future boarding can switch to the vehicle's
   current trip. After two turns the same vehicle can face the same way
   again. The [vehicle card](../frontend/src/rider/scheduled.ts) compares
   the selected boarding time with the latest fix. Once half a cycle has
   elapsed, even a terminal-to-terminal ride in the original direction
   has finished. This rule applies only to the simulator. A real GPS
   reading has no trip identifier or known repeat interval, so a single
   fix cannot distinguish a long delay from a later trip in that direction.
   Predictions stop when a fix is over 45 seconds old or off route.
4. **Find direct rides.** The [direct route index](../packages/transit/src/direct.ts)
   uses the ordered stops on every line serving the origin. Both directions
   are available in the catalogue. For each destination, stop order selects
   a single direction per line. Keep each vehicle in departure order and
   calculate its arrival using the same segment and dwell times as the
   planner. The first vehicle to arrive can depart later. The UI identifies
   it even when it falls outside the first two departures. A simulated run
   after a turn carries its own label. The [journey map](../frontend/src/rider/approaches.ts)
   includes vehicles approaching the boarding point on **any** direct line
   serving both stops. On the stop board, a marker offers boarding only if
   the vehicle still calls at that stop on its current run. Choosing the
   same vehicle again from the map, list or search keeps the selected ride.
   For a different vehicle, `lineRides()` checks the selected line, ordered
   stops and direction against current departures. The **Vehicles** list
   shows matching runs first with **Board at** and a time. Matching a
   direct ride needs only the departure board. For a transfer, look up the
   same leg in the current plan and apply the map's connection rules.
   During an untimed trip, replacements can serve the first change on
   another line. The rider can still inspect a vehicle that has passed or
   is going the other way without receiving boarding instructions for it.
   The [vehicle card](../frontend/src/rider/LineDetails.tsx) updates the
   departure estimate with each report and rechecks departures between
   polls. After boarding, the destination stays visible while the vehicle
   is still heading there. On an unscheduled run the card counts remaining
   stops only after a fresh, on-route fix puts the vehicle over 30 m beyond
   the boarding point. Within 30 m of the destination it advises waiting for
   the vehicle to stop. A moving fix can lose its arrival estimate just 5 m
   past the stop; retain the warning without a time. Only a position over
   30 m beyond the target can establish that the vehicle has passed it.
   An open [boarding guide](../frontend/src/rider/BoardingHelp.tsx)
   remembers its stop and direction if the time expires or GPS disappears.
   It prompts the rider to check departures and restores focus to the
   button, vehicle card or route heading when dismissed.
5. **Plan.** Start at the chosen stop and relax downstream arrivals one
   boarding at a time. Keep an improvement only when it reaches a stop earlier.
   Changing vehicles requires a shared stop ID and 240 s. Equal-speed simulated
   services need only the earliest feasible unit per line and direction.
   Evaluate GPS units individually because a faster vehicle can overtake
   another. Once a complete trip exists, skip a transfer, departure or
   downstream scan at or after the best arrival. All onward travel takes
   positive time. Offer the fastest arrival first and retain alternatives that
   require fewer changes. Sum flat NPR fares once per leg. The map checks
   each alternative against both neighbouring legs of the selected trip.
   Its current run must leave at least four minutes after the previous
   arrival and reach the next change at least four minutes before the
   connecting vehicle departs. Use each vehicle's own estimated speed.
   Later runs still appear in the list. A timed trip can have no current
   markers, for example when both vehicles must first turn around.
6. **Continue at a change.** [Opening a leg](../frontend/src/rider/Rider.tsx)
   keeps its boarding stop, alighting stop and direction in the URL even
   when no vehicle has an estimate. **Back** recalculates from the original
   origin. A bus leaving a stop cannot establish whether the rider boarded.
   Tapping **Rides from here** starts a new search from the named interchange,
   keeping the destination and discarding the previous vehicle, time and
   option. It looks for departures from now, even if the original plan
   reaches the interchange later. For the planned connection, tap the
   interchange on the map. The rider can start a new search after the first
   vehicle passes the change, turns or loses signal. Later changes still
   require 240 s each.
7. **Degrade gracefully.** Without a complete timed path, run the search on
   route geometry and nominal speeds, include transfer allowances and label
   the result as excluding waits. A disconnected pair has no itinerary.
   For a trip with changes, look up every direct departure to the first
   change. The [first ride list](../frontend/src/rider/DirectRides.tsx)
   and the map share these results. The map excludes later simulated runs.
   On Koteshwor → Nagarkot, for example, a B12 can take the rider to Jagati
   even when the route summary shows B9 → S6 and neither line has a time.
   Keep the summary fare with its route codes and show the fare for each
   first ride separately. The open list keeps Jagati as its destination
   through GPS updates. If a complete forecast appears, the rider can
   close the list to see the new plan.
   Stop boards list the directions that lack estimates separately, using the
   catalogue to exclude departures past a terminal. Even with a timed
   transfer, the direct list stays available if its vehicles lose signal.
   Choosing **Direct** preserves that preference across updates and sign-in.
   A service interruption still ages the last snapshot against elapsed client
   time. A new catalogue version forces a refresh before projections are reused.

The [planner](../packages/transit/src/planner.ts) uses the round-based
approach described by Delling, Pajor and Werneck in
[*Round-Based Public Transit Routing*](https://www.microsoft.com/en-us/research/publication/round-based-public-transit-routing/).
Each round allows one more boarding. Aayo scans departures at each improved
stop, so the same route can be examined several times in a round. The
separate direct list keeps slower one-seat rides visible even when they
cannot improve the earliest arrival.

For a pin or phone location, a [short-lived worker](../frontend/src/rider/useFootpath.ts)
finds the first or last walking leg. The rider can choose a different stop
or continue manually after denying location access. On the origin side,
withhold departure offers while the path is pending, then allow the walk
at 70 m/min, rounded up, plus two minutes to board. The map, planner and
replacement list use the [same cutoff](../frontend/src/rider/walk.ts).
Add the last walk to the arrival at the final stop. A missing path or a
4.5 s timeout leaves a labelled straight-line estimate. Swapping endpoints
can reuse the paths. [RiderLayout](../frontend/src/rider/RiderLayout.tsx) keeps
the pins and paths in memory while the rider checks fares, opens downloads,
visits sign-in or settings, or writes a suggestion. Guide and account links
use a [history marker](../frontend/src/rider/GuideLink.tsx) to return to a
known rider screen. A copied account link has a [validated return path](../frontend/src/rider/navigation.ts)
with public selections only. The navigation hook checks the tab before
rendering the map so a transition to another screen cannot clear the pins.
Clearing a trip, switching rider tabs or loading a new document, including
after successful authentication, discards the pins. Saving a journey keeps
only the two stop IDs.

React caches failed imports on each `lazy` component. The [page loader](../frontend/src/main.tsx)
keeps that component for one visit, above its `Suspense` boundary. After
a failed script or stylesheet download, **Try again** resets the route's
error boundary. That gives the page a fresh import while the parent layout
retains the walking paths. **Back** remains available during the download.

The planner does not model walking between different stops or bays,
service calendars or future traffic. The [reference check](simulation.md#check-the-journeys)
measures agreement with the simulator. Field accuracy requires observed trips.

### Returning to a list

The [rider layout](../frontend/src/rider/RiderLayout.tsx) remembers up to
32 visits in memory. Each entry belongs to a history index, a router key
and a validated rider URL. This distinguishes two visits to the same stop.
Opening a different ride after Back discards the unused forward entries.
Dialogs close when the visit changes. Search text, walking coordinates,
GPS readings and DOM nodes stay out of the saved entries.

- Before navigation, record the sheet height setting, vehicle filter,
  [expanded lists and batch counts](../frontend/src/rider/PanelLists.ts),
  scroll position and the visible selected row's ID and vertical offset.
  On return, restore the list controls first, then place that row at the
  same offset. If the row is gone, use the previous scroll position.
  Apply the space for the **Top** bar before moving keyboard focus.
- The route's **Back** button can skip consecutive direction and vehicle
  details for the same board or trip. It uses browser history only when
  the matching parent is known. A direct link constructs a local list
  instead. A stop opened from a timeline can return to that exact stop
  on the route. A guide returns to a trip summary, vehicle card or list.
  If a stop board is awaiting GPS, defer the deep scroll until it has
  rows, and cancel it if the rider has already scrolled or moved focus.
- On a feed change, a direction may move between the timed and untimed
  lists. Capture the focused row before React updates the board. If a
  planner departure disappears, focus the matching route or trip summary.
  When someone is simply reading, preserve the middle row without taking
  focus. Always recompute departures from the current feed.

The [navigation tests](../e2e/scroll.spec.ts) check both viewport reach
and whether a sticky control covers the top or bottom of a target.

### Distinguishing nearby stretches of road

On S6 towards Nagarkot, a position error of 30 m can place the minibus
closer to a stretch it passed over 600 m ago. That can reverse the apparent
direction and put the vehicle on the wrong departure board. To check the
match, the [ingestion transaction](../backend/src/fleet.ts) reads the one
stored fix before replacing it. It keeps no track history.

- To check a bend, use consecutive on-route observations at most
  45 s apart. To consider a different segment, both observations must
  be within 30 m of their respective segments, allowing 1 mm for rounding.
  Keep a position already on the line within that rounding tolerance.
- Estimate possible travel from elapsed time and the fastest of the route
  speed and the two reported speeds. Allow 30 m of error at each end.
  A jump beyond this range, a change of direction away from a terminal
  or a vehicle waiting near a terminal prompts a second look.
- Compare reachable segments in both directions. For a moving vehicle,
  prefer the best heading match within 45°; if the closest segment is
  reachable, changing the match requires a better alignment. Below 3 km/h
  keep the previous direction away from terminals. Allow a turn at either
  end, including when a short bend separates the vehicle from the stop.

The result estimates distance along the route and direction. A cold start,
a poor heading or two parallel roads can still give the wrong answer.
[OSRM Match](https://project-osrm.org/docs/v5.24.0/api/#match-service)
and [Newson and Krumm](https://www.microsoft.com/en-us/research/publication/hidden-markov-map-matching-noise-sparseness/)
describe approaches for longer traces. Aayo uses the assigned shape and
one previous observation, with no external matching service.

### Returning from a diversion

A T1 tempo going via Sundhara can cross its assigned route at an angle
that makes it look bound for the opposite terminal. Once a fix is over
60 m from the route, `offRoute` stays true until two consecutive fixes
pass these checks:

1. Both are within 60 m of the route and at most 45 seconds apart.
2. The second reports at least 3 km/h. Its projection has moved forward
   in the indicated direction by more than 1 mm and no farther than the
   travel allowance used for bends, including 30 m of error at each end.
3. Each moving reading points within 30° of its own segment in that same
   direction. Ignore the previous course if its speed was below 3 km/h.

Distances allow 1 mm for rounding. The server stores the pause on the
latest fix. A reporting gap, restart or change of route geometry cannot
by itself clear it. If the route shape changed, a fix below 3 km/h also
starts paused: the old direction can refer to a different stop order.
On upgrade, the server checks stored distances against the new limit.
An assignment reset or expiry of the retained fix
removes this history. The [250 m allowance for boarding bays](network.md#give-riders-directions)
measures a bay's distance from its stop area, separately from vehicle GPS.

On the rider's map the marker stays at the reported position. A pause
symbol replaces the direction arrow and the button name includes **Off
route**. A selected ride keeps its intended terminal and stop order
through **Show full route**. Opening the vehicle without a selected
direction shows **Direction unknown** and both terminals. Another
vehicle can still provide a departure.

These are pilot settings. Nearby roads can coincide, GPS can drift,
and a vehicle can pass a stop without serving it. Before a known bypass,
[suspend the feed and notify riders](devices.md#when-a-vehicle-will-skip-stops).

## Storage and identity

```mermaid
erDiagram
  VEHICLES o|--o| DEVICES : "assigned to"
  DEVICES ||--o| FIXES : "latest reading"
  VEHICLES ||--o| SUGGESTION_BOXES : "one recipient"
  ACCOUNTS ||--o{ SUGGESTION_BOXES : "accepts"
  ACCOUNTS ||--o{ SUGGESTIONS : "receives"
  VEHICLES {
    text id PK
    text name
    text route_id
    text mode
    int simulated
    text revision
  }
  DEVICES {
    text id PK
    text token_hash UK
    text vehicle_id FK,UK
    int assigned_at
    int enabled
    int simulated
    text revision
  }
  FIXES {
    text device_id PK,FK
    int recorded_at
    int received_at
    real lon
    real lat
    real speed
    real heading
    real distance
    int direction
    int off_route
    text shape_version
  }
  ACCOUNTS {
    int id PK
    text username UK
    text password_hash
    text preferences
  }
  SUGGESTION_BOXES {
    text id PK
    text vehicle_id FK,UK
    int owner_id FK
    text office
    text public_key
    int invited_at
  }
  SUGGESTIONS {
    text id PK
    int owner_id FK
    text box_id
    text vehicle_id
    text route_id
    int sent_at
    text envelope
  }
  EVENTS {
    int id PK
    int at
    text action
    text subject
  }
  SETTINGS {
    int singleton PK
    int demo
  }
```

[SQLite schema v8](../backend/src/database.ts) uses strict tables, foreign
keys, WAL and `synchronous=NORMAL`. A power failure can lose recent commits.
New file databases use 1 KiB pages with an automatic checkpoint after
4,000 pages. Small fixes share less of each page with unrelated records.
Existing files retain their page size. The [GPS writer](../backend/src/telemetry.ts)
groups reports ready in the same event-loop turn, up to 64. Each sender
still authenticates independently. An invalid fix rolls back to its
savepoint. A database failure rolls back the group. The server sends 202
only after the outer transaction commits.

The `settings` row locks a file to one mode. Routes live in the catalogue;
startup checks all actual `route_id` references and vehicle types. Each nullable assignment is
unique and each device has at most one fix. The server normally removes
fixes older than 24 h within one minute. The last 500 fleet changes retain
the action and subject ID; the dashboard reads the newest 100.
Schema v7 adds [community review](community.md). Schema v8 adds
[directional traffic aggregates](service.md#traffic-and-retention).

| Principal | State and permitted writes |
| --- | --- |
| Guest | Public reads, local bookmarks and language, encrypted suggestions to opted-in vehicles. Nearest-stop coordinates stay on the device. |
| Rider | Optional username and Argon2id password hash. Own preferences, password and deletion. Selected stop IDs can reveal travel habits. |
| Recipient | A non-operator account can accept invitations. One browser per invitation holds the reading key. Notes stay with the original account through a change of vehicle ownership. |
| Operator | Reserved `admin` row; external password. Own preferences plus vehicle, device, assignment and invitation changes. No inbox access. |
| Sender | A random 32-byte token for one device. Hardware key digests persist in SQLite. [Browser pairing](devices.md#pairing-protocol) uses a five-minute single-use code and a temporary key, with digests in in-memory SQLite temporary tables. |

The [session layer](../backend/src/auth.ts) reads the account role on the
server and checks the origin of browser writes. Cookies refer to process-local
sessions that expire after eight hours or a restart. The [preference API](accounts.md#saving-preferences)
compares a revision in the same transaction as the update. Other devices
can refresh without losing unrelated edits. [Fleet changes](devices.md#administrative-api)
use a quoted `If-Match` revision. Routine telemetry does not change editor
revisions. Moving or disabling a device, rotating a key or changing a vehicle's
route clears the previous fix. Use [online backups and offline restores](backup.md)
and protect every copy.

The [suggestion workflow](suggestions.md) uses a different identity from
device pairing. A GPS token cannot read notes. The service checks the vehicle,
route and active suggestion box before recording an encrypted message for
its owner. A printed link names a particular box and stops working on
disconnect. Notes contain the original IDs as historical context. Only
the account reference is a foreign key, so replacing a box cannot move
delivered notes into its successor.

Opening the [form](../frontend/src/suggestions/Suggest.tsx) from a vehicle
card pushes a TanStack Router history entry with the vehicle ID, route ID
and box ID. The previous entry already identifies the selected ride.
Returning to it preserves the boarding stop, change and final destination
without copying those fields into the form URL or submission. If the route
has changed since the card was displayed, the form asks the rider to check
the vehicle again. A scanned sign has no previous card, so it links to the
current vehicle on the map.

## Caching and drawing

- The [HTTP layer](../backend/src/responses.ts) serves only known build files.
  At startup it verifies the map file hashes and checks that every referenced
  road and walking tile exists. Fingerprinted assets have a one-year immutable lifetime.
  HTML, notices, the original map downloads and the catalogue revalidate
  with weak ETags. For non-font payloads over 1 KiB, the server compares
  advertised Brotli and gzip quality weights, preferring Brotli on a tie.
  It sends plain bytes when neither is enabled. Each resource caches its
  encoded bodies separately and sets `Vary: Accept-Encoding`. The main
  app scripts and styles and Valley overview use Brotli quality 11 at
  startup. Other Brotli bodies start at quality 5 on demand. After eight
  Brotli reads of the same compact fleet or delta, the server tries quality
  11 in the background. Only a smaller result can replace the encoding
  for that exact body. At most two jobs can run, each with at most 256 KiB
  of uncompressed input. Gzip stays at level 4.
- The [live feed](../backend/src/feed.ts) shares a snapshot for up to one
  second. `GET /api/live` returns a complete JSON fleet by default. A rider
  may echo the last `Aayo-Cursor` in `Aayo-Base`. All readers of the same
  snapshot share the cursor. Past public frames in RAM can serve as bases
  for eight seconds (at most eight bases), independent of how many riders poll. The server
  drops older bases on each rebuild. An idle timer releases the entire
  cache eight seconds after the last rebuild. The server constructs each
  requested update once per base per snapshot. There is no per-rider
  subscription or database table of public frames. Live, session,
  admin and health responses use `no-store`.
- With at least 1,000 visible vehicles, [the single writer](../backend/src/fleet.ts)
  records which vehicle IDs may have changed. The next frame reads those
  rows from SQLite, so a failed batch can trigger a reread but can never
  publish a rolled-back fix. Every frame still checks expiry and recomputes
  traffic. A different base, edit, clock reversal, membership change,
  more than 8,192 changed IDs or more than a quarter of the fleet changing
  forces a full query. Use `bun run capacity:replay --refresh` to compare
  each frame against the full query.
- A reader can request `Aayo-Full: columns-v1` on every live GET, including
  the first. This preference is independent of the base. On a full read,
  `columns` holds parallel arrays in public vehicle order. For vehicle `i`,
  use `time - age[i]` for its capture time (ms), `[lon[i], lat[i]]` for
  its reported position and `mm[i] / 1000` for projected metres. All other
  columns are absolute. A false `unscheduled` flag means the optional
  property is absent. Look up optional `departures[i]` and `suggestions[i]`
  for a simulated dwell or a public suggestion box. Route speeds come from
  the shared `traffic` table for `routeId:direction`, excluding off-route
  and scheduled units. A full response always replaces every previous row
  and table. Empty fleets, older servers and unsupported preferences use
  ordinary `vehicles`. A client that ignores this option can still use deltas.
- An update contains the base cursor, current server time, catalogue version,
  changed rows by index and changes to speeds by route and direction.
  Only echo cursors beginning with `v2-` when using the current decoder.
  The [wire format](../packages/transit/src/feed.ts) groups similar numbers
  into JSON arrays to improve compression. Start at index −1 and add each
  positive `changes` gap to locate the next row in the previous **complete**
  list, before filtering or sorting for display. At the same array offset:
  - `elapsed` is the increase in capture time in ms. `mm` is the change
    in projected distance in millimetres, the existing public precision.
  - Add `dx / 2^46` and `dy / 2^48` to the previous longitude and latitude.
    The accepted coordinate ranges each lie within one binary exponent.
    These are exact integer counts of adjacent double-precision values.
    Recheck this assumption before changing the service area.
  - `speed`, `direction`, `offRoute` and `heading` are absolute. A `null`
    heading repeats the prior one. `departures` maps absolute fleet indices
    to known demo departure times. Absence clears a changed row's departure.

  The `traffic` field is a patch per `routeId:direction`. Keep omitted
  sections, replace a numbered section on a numeric value (including zero)
  and remove it on `null`. A `null` table clears the whole direction, even
  without a new fix. Copy the table before modifying it; vehicles in the
  previous frame can share it.
  [Restore the fleet](../packages/transit/src/feed.ts) before applying
  freshness rules. No GPS coordinates or times lose precision. New devices,
  withdrawals, expired rows, assignment changes, a server restart, a clock rollback
  or an unknown cursor cause a full response. A missing header also works
  with older clients, servers and proxies.
- Send `Aayo-Delta: names-v1` with the base to accept a `names` object.
  Its keys are absolute row indices, independent of movement. Copy each
  affected row before replacing its public name. A single same-route
  vehicle edit between frames can take this path, with an immediate
  committed reread and the same membership checks. A reader without this
  capability gets a full fleet across that edit. Two edits between server
  frames or any other revision change invalidate every base. A rider
  can miss intermediate frames if each edit was observed by the server
  and the rider's base is still retained.
- A native reader can start with ordinary JSON. To adopt the web protocol,
  keep the last successful response's cursor and reconstructed fleet together
  in memory. Never send a base unless that exact fleet is available. Replace
  both together after decoding. If a delta fails validation, request a full
  fleet on the next poll. Keep ageing the last confirmed fixes during a
  network interruption. Public reads need neither a session nor a device
  credential. See the [feed equivalence cases](../backend/test/feed.test.ts)
  for examples of signed ages, fractional coordinates and expired bases.
- Map and search retain the entire public fleet. A stop board only forecasts
  lines serving that stop. The route view computes its own estimates; the
  planner uses the complete departure index for transfers.
- The [rider clock](../frontend/src/clock.ts) starts at the snapshot time
  and counts elapsed time on the handset. A second rider can receive a
  snapshot prepared just before a bus left. An identical snapshot timestamp
  on the same catalogue keeps ageing even after a long pause. For a newer
  snapshot, keep counting from the previous estimate if it lags by at most
  the cache lifetime plus the request duration. A larger gap, a backward
  server timestamp or a different catalogue resets the clock. The original
  snapshot and GPS timestamps stay intact.
- A [small script](../frontend/src/queries.ts) starts the session and catalogue
  reads while the rest of the interface downloads. Only visible rider pages
  also request positions. Once the catalogue arrives, the Valley overview
  can load alongside the rest of the app. Local tiles wait for the camera.
  The public catalogue and GPS reads omit cookies and
  referrers. Starting the session check early lets a returning rider's
  language and home stop arrive in time for the first view. Public browsing
  still works if the session check fails.
- The interface uses the same TanStack Query client to reuse pending reads
  and fresh results. It rechecks positions older than two seconds on mount,
  then [polls](../frontend/src/rider/network.tsx) every five seconds while
  visible. If a departure falls between polls, a timer updates the visible
  board, itinerary or vehicle just after the boarding deadline, without
  requesting more data. A replacement snapshot resets a 5.3 s fallback
  timer. Independent age deadlines expire forecasts and positions even if
  a request stalls. Between those deadlines, a change in boarding time can
  reuse the live and practice marker lists. The selected card updates the
  report age and scheduled distance once a second without recalculating
  the fleet. A slow first report leaves
  route directions available while the planner checks departures. The
  catalogue stays fresh for five minutes.
  A new network version in the feed forces a refresh. The dashboard checks
  the fleet every ten seconds.
- The startup script listens for interruptions before it requests GPS.
  When the page becomes hidden or the phone goes offline it cancels the
  pending read, even if the catalogue or interface is still downloading.
  Otherwise the response could offer a bus withdrawn in the meantime.
  A fresh offline tab can miss its first `online` event. While visible and
  disconnected it rechecks `navigator.onLine` every five seconds without
  sending a request. Reconnection resumes GPS and refreshes stale session
  data. A failed GPS request alone leaves other online actions available.
  The rider view subscribes to TanStack Query's visibility and connection
  state. Becoming visible starts the polling timer even when a recent
  response can supply the first view. On [switching back or
  reconnecting](verification.md#switching-apps-during-a-gps-update), or
  returning from another page, check the age of the cached response. If
  it is at least five seconds old, wait for the first online refresh
  before showing markers and boarding times. **Checking GPS…** keeps the
  route and planned change available. If a visible focused control disappears
  along with the vehicle card, move focus to the route heading. Restore the
  card only if the rider leaves focus and the scroll position there.
- Regular polls leave the last reading visible. Offline or after a failed
  request, the page warns that updates have stopped. If the first GPS
  request fails, show the directions from the catalogue without times.
  TanStack Query marks a retry as pending when there is no cached
  response. Check whether a request already finished before displaying
  the loading state. This keeps the warning, route list and keyboard
  focus in place while retrying. An empty successful response clears the
  warning and leaves the routes untimed.
  Estimates expire after 45 seconds and positions after five minutes. If the selected
  vehicle is off route, delayed or missing, **Other departures** opens the
  vehicle list only if another run can still serve both selected stops.
  The list puts eligible rides first, in departure order.
- [Line details](../frontend/src/rider/LineDetails.tsx) record the focused
  action before React updates the page. **Rides from here** and **Other
  departures** can move between the route and the vehicle card. If the
  browser loses focus during that move, return it to the same action,
  falling back to the card or the heading. An open boarding guide keeps
  its own focus and directions until the rider closes it.
  The travel panel listens for keyboard focus on its buttons and links
  and scrolls the nearest edge into view. This keeps a stop or departure
  clear of the bottom navigation on short phones.
  If a focused stop becomes hidden after departure, focus moves to
  **Show earlier stops**. If that button disappears, focus moves to
  **Stops**. A vehicle leaving the list takes focus back to **Vehicles**.
  When a rider scrolls away from a control to read another stop, keep
  the row at the centre of the panel in place if it still exists. If
  the old control disappears, focus the panel without scrolling back.
- [Canvas rendering](../frontend/src/map/TransitMap.tsx) separates the streets
  from the transit overlay. The [street queries](../frontend/src/map/useStreets.ts)
  fetch road tiles for a canvas slightly larger than the map. A short pan
  moves this canvas without new requests. Small zooms scale it temporarily
  and redraw at full resolution after 130 ms of inactivity. Going beyond
  the buffer starts a new drawing immediately. Detailed streets load around
  zoom 16. A missing tile leaves the other roads visible and shows a warning
  beside the attribution.
  The [map indexes and tiles](geography.md#downloads-and-browser-delivery)
  and fonts all come from this server. The map fetches omit cookies and
  referrers. Their URLs can still reveal which area is in view, so keep
  request details out of access logs.
- [Marker placement](../frontend/src/map/markers.ts) uses the same map space
  for controls, terminal names, vehicles, stop buttons and street labels.
  A `ResizeObserver` measures the controls. The browser measures English or
  Nepali terminal names when the selection, language, map dimensions,
  controls or font change. Closing a ride preview can uncover a pin even
  when the width stays the same. Panning and GPS updates reuse the measurements.
  Stop captions use the reserved box’s top and left edges directly to avoid
  rounding into a neighbouring control.
- The [direct trip view](../frontend/src/map/journey.ts) highlights the
  recommended ride over the other direct lines. It tries to include up to
  1 km of road before boarding on each approach. If the stop names would
  overlap, it tries half that distance and then the ride alone. Fitting
  uses the route geometry, so a moving bus does not pull the camera away
  from the stops. The count includes eligible vehicles outside the view.
- For a trip with changes, the [map](../frontend/src/map/TransitMap.tsx)
  reserves the interchange rings before placing vehicles. Tapping a change
  opens the same connecting ride as the planner, or its route if there
  is no full timed connection. Both stops and the selected option stay in
  the URL. At Valley scale the overview shows the changes first. Zooming in
  reveals intermediate stops along the selected legs, then other nearby
  stops as local roads appear. Tapping an ordinary stop changes the destination.
- The [selected ride](../frontend/src/rider/useTrip.ts) supplies the same
  [traffic sections](../frontend/src/traffic.ts) to the map and the stop list.
  Use the direction of the requested departure, including after a scheduled
  turn. Suppress traffic while diverted or disconnected.
- [Vehicle motion](../frontend/src/map/motion.ts) follows the bends in the
  route. Scheduled units move for up to 15 s from a fix using the schedule
  and stop waits. Live and practice senders need two consecutive forward fixes within
  15 m of the line, at most 20 s apart, with plausible separation. That
  transition lasts 40% of the interval, capped at 1.8 s. No display position
  feeds back into predictions. The camera stays still while a selected
  vehicle crosses the centre. Pan or zoom to take control; recenter to follow.
- The map reserves space along the marker's path when placing other vehicles,
  labels and stop buttons. If space is tight, the marker updates without
  animation. Changing the view cancels the movement. **Pause motion** and
  reduced motion keep GPS updates and skip smooth transitions.
- The map prioritizes a selected vehicle and shows at most 48 vehicle symbols.
  On a route it reserves the endpoints, then tries to fit a vehicle and an
  intermediate stop before filling the remaining space. If every visible
  vehicle is covered, a line can connect one displaced symbol to its GPS fix.
  Stop dots stay at their coordinates. A transparent 24 × 24 CSS pixel button
  can move up to 6 px around its dot. If it cannot fit, the map draws a smaller
  dot. For closely spaced interchanges or endpoints, the name can act as a
  separate button. A line connects each change label to its location. If
  the name would overlap another target, the next route code or change
  icon can stand in for it. The button's accessible name and the trip list
  retain the full stop name. The map measures the current text size and
  reserves room for the labels, scale and OpenStreetMap credit. On short
  screens the layer switches use icons in a single row. The buttons keep
  their labels for screen readers and expose their on/off state.
  Zoom, layer controls, search and the route list
  give riders other ways to find a stop when buttons cannot fit.
- The [GPS reporting area](devices.md#send-a-gps-fix) extends beyond the
  [street extract](geography.md#drawing-conventions). Selecting a vehicle
  outside that extract shows its last coordinates and the assigned route.
  The marker returns when the vehicle re-enters the mapped area.

See [performance](performance.md) for measured load and limits.

## Moving from the starter

This replaces the in-memory Flask app, sample sender, standalone map and
earlier frontend. The starter kept the five sample positions in process;
there is no durable starter database to migrate. Keep a copy of any external
operator data and configuration. Build from the lockfile in the repository
root and switch the UI, server and sender configuration together.

| Earlier integration | Replacement |
| --- | --- |
| `/api/metadata`, `/api/stops`, `/api/routes` and detail URLs | Read `/api/network` and index its stops and routes by ID. |
| `/api/vehicles` | Read `/api/live` and compare `networkVersion` with the catalogue. |
| Route ETA and `/api/trip-plan` endpoints | Compute `departures` and `plan` in `@aayo/transit`, or open `/plan?from=sankhu&to=aakashdhara`. |
| Sender posting to `/gps` or the old telemetry body | [Register and assign](devices.md) each device, then use the authenticated `/api/telemetry` contract. |
| Flask development server and separate client | One origin for the built site and API, or the [Vite development proxy](../tools/dev.ts). |

Old clients need these changes. There is no compatibility shim. Test in an
isolated deployment before redirecting a fleet.
