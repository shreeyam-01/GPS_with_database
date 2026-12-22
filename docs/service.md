# Service with partial GPS coverage

Start with **Routes**. Select a direction, read the usual interval and tap it
to see how many vehicles are registered and which ones lack an enabled GPS
assignment. Reverse the direction to check the other stop order. A rider can
still use these stops, find a transfer and compare prices without an arrival time.

| Information | Source | Meaning |
| --- | --- | --- |
| Stops, directions, approximate intervals and fare | [Checked catalogue](network.md#supply-an-operator-catalogue) | A description of the service. An interval does not establish a departure. |
| Registration and enabled GPS | `GET /api/services` | Public vehicle labels and routes. Do not put personal names in vehicle labels. The response excludes keys, device IDs and accounts. |
| Reporting vehicles | `GET /api/live` | Latest position per device. No implied pickup for parked, past, diverted or stale vehicles. |
| Time to ride and change | [Planner](architecture.md#from-positions-to-a-trip) | Uses the current trip to its terminal. A journey without a timed connection excludes waiting. |

The default local [road service](simulation.md) exercises all three levels:
B1 has a device on every vehicle, B21 to Dhulikhel has 7 of 12 and B20
to Panauti has none. No one has verified these proportions with an operator.
The registered fleet is separate from the count reporting now.

## Traffic and retention

```mermaid
flowchart LR
  Unit[Authenticated sender] --> Match[Match on assigned route]
  Match --> Latest[One latest fix per device]
  Match --> Pair{Usable consecutive readings?}
  Pair -->|Yes| Bin[Sum metres and time by directed section]
  Bin --> Recent[Current and previous five-minute bins]
  Recent --> Board[Stop times, trip planner and traffic colours]
  Latest --> Board
  Catalogue[Route catalogue] --> Board
  Catalogue --> Offline[Opt-in offline copy]
```

In the same transaction as a new fix, [traffic.ts](../backend/src/traffic.ts)
compares it with the last accepted projection. It uses forward progress over
1–45 seconds, within one stop-to-stop section and direction, up to 80 km/h.
It excludes off-route fixes, turns, retries, readings within 30 m of a stop,
and all samples from the constant-speed test profile. A stationary vehicle
between stops contributes elapsed time. This can indicate a queue, a red
light or a breakdown. Short sections may never have enough usable data.

The latest position expires publicly at five minutes, predictions at 45
seconds. Maintenance sweeps raw fixes older than 24 hours and five-minute
bins older than 14 days at startup and every minute. The bins contain no
driver, vehicle, device or point history. On a quiet route one vehicle can
supply the entire estimate. Treat even aggregated history and backups as
restricted. The practical storage ceiling per active catalogue is 4,032
bins per directed section plus the current bin, with no rows for empty bins.
Changing the catalogue version isolates old results.

The live query reads two time buckets using the primary key. It requires
at least three samples and 30 seconds of total observation, then divides
total distance by total time. For ETA, recent speed gets 80% weight after
clamping to 2 km/h through 1.5 times the route's usual speed; the remaining
20% is nominal. With no evidence, the [standard forecast](architecture.md#from-positions-to-a-trip)
applies. Traffic colours on the selected route compare observed to nominal
speed: red below half, amber below 80%, otherwise green. **Recent traffic**
lists the same sections in words and compares their summed time to normal.
These observations reflect transit vehicles, not all traffic on a street.
They do not predict collisions, strikes, future queues or service cancellation.

For analysis, the second index supports looking up one route, direction and
section over a period. Example query against a protected [backup](backup.md):

```sql
SELECT bucket, samples, metres * 3600.0 / elapsed AS kmh
FROM traffic
WHERE network = ? AND route = ? AND direction = ? AND section = ?
  AND bucket >= ? AND bucket < ?
ORDER BY bucket;
```

Use catalogue version, route ID, ±1, the lower zero-based stop index and
Unix milliseconds. Before reusing historical observations for time-of-day
prediction, compare them against held-out trips, in both directions and
at different times, including missed departures. Measure early and late
errors separately. The current planner uses recent evidence only.

## Before opening a public site

Serve the [live deployment](deployment.md) on its own HTTPS origin.
`/about` and `/ne` are pre-rendered in English and Nepali with canonical
URLs and links to route pages. `/sitemap.xml` lists those guides. Confirm
`APP_ORIGIN` first. Keep the local demo and its operator shortcut private.
The pilot is suitable for a product walkthrough, not travel advice.

Verify the route signs, designated bays, both directions, actual intervals,
service days, last departures and fare class with each participating operator.
Compare [rider fare guidance](fares.md) with the current posted schedule.
Agree on consent, event and backup retention, [community moderation](community.md)
and [driver onboarding](devices.md) before collecting data. The roster
publishes vehicle labels even when no tracker is installed.

## Native app roadmap

1. **Field-test the web app first.** Check [offline use](offline.md), cold
   phone GPS, battery consumption, Nepali text and screen-reader navigation
   on physical devices. Walking times use straight-line distance at 70 m/min;
   survey safe crossings and entrances before adding footpath routing.
2. **Start with an Android rider app.** Share `packages/transit`, deep links,
   API contracts and TanStack Query. Put the versioned catalogue and street
   package in app-private storage. Test interrupted updates, deletion, low
   storage and reconnect. Request foreground location only when needed.
3. **Pilot a separate sender with consenting crews.** Verify battery use and
   GPS fidelity against hardware, with explicit start, persistent sharing
   indicator and stop. Keep capture timestamps through network gaps. Review
   platform restrictions before enabling background location; the web sender
   stays foreground-only. Recheck key custody and recovery on each platform.
4. **Expand after evaluation.** Validate on iOS and publish a measured ETA
   error distribution by corridor before offering departure alerts.
