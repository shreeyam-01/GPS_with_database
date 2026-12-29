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

The [42-route demo](simulation.md#in-process-demo) exercises all three levels:
B1 has a device on every vehicle, B21 to Dhulikhel has 7 of 12 and B20
to Panauti has none. In the [shared local service](simulation.md#shared-local-service)
B1 starts with 12 of 12, B21 with 7 of 11 and B20 with 0 of 11.
No one has verified these proportions with an operator.
The registered fleet is separate from the count reporting now.

## Choosing and following a ride

| Rider question | Reference | How Aayo answers |
| --- | --- | --- |
| Where am I going, and where do I start? | [Pathao Nepal bike](https://pathao.com/np/bike/) and [car](https://pathao.com/np/car/) explain pickup and destination selection and estimates. | Set either endpoint first. Choose a stop, drop a pin or use phone location. A pin includes the walk to a fixed stop. Check the route sign and the boarding side there. |
| Which departure can I take? | [Google Maps transit departures](https://support.google.com/maps/answer/6142130?hl=en) and [Transit trip planning](https://help.transitapp.com/article/94-plan-a-trip-from-a-to-b) show departures and alternatives. | Search opens a stop board; **Directions** starts a trip. Compare time, changes, route codes and example fare. A trip with no complete estimate excludes waiting. Inbound GPS at a terminal cannot confirm a return trip. |
| Where should I get off? | [Transit GO](https://help.transitapp.com/article/549-how-to-use-go) provides guidance during a trip. | **Track** follows a selected vehicle. Watch the remaining stops, the upcoming change and the final walk. Only the rider knows whether they boarded. When a signal drops, check the status and other departures. |

These are design references. Aayo has no booking, pickup guarantee or
payment. Its pilot prices are examples; use the [fare guide](fares.md)
and confirm the applicable fare with the operator. A field trial still
needs to verify boarding points, walking routes and estimates.

### Finding your place again

- Search for `Ra`. Tap **Routes** beside the count to skip the matching
  stops. Tap **Stops** to return. A stop name opens its board, while
  **Directions** uses it as the destination. The × clears the text and
  keeps search open. **Close** returns to the screen underneath.
- On a phone, **Expand details** opens the longer list. **Show map**
  brings the map back. On a long list, tap **Top** or select the same
  list tab again. Selecting **Plan trip** again keeps both endpoints.
- Open a stop near the end of B1, then use the arrow beside **B1** on
  the stop board to return to that stop on the timeline. From a ride,
  **Back** returns to the list or itinerary. Browser Back and Forward
  move through individual selections, including changes of direction.
- Open **Fares & discounts** from **Routes** to jump to fares, discounts,
  night service or passenger rights. **Back** goes straight to the trip
  or route list. **Saved** has the offline download and an **Undo** action
  for the last trip removed while that page stays open.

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

## Standalone GPS worker

Build with Bun 1.5.0 from the repository root:

```sh
bun run build
bun run build:server
bun run build:worker
bun run test:load
```

The test starts its own loopback live server, registers 530 vehicles,
provisions 307 GPS senders and starts the separate `dist/aayo-gps` process.
It issues nine bursts of 500 public reads, five seconds apart. It checks
the reporting fleet, fix age, movement through successive timestamps and
traffic observations. On Linux x64 on 22 December 2026 all 4,500 reads
succeeded (28 ms p95, 30 ms maximum). All 307 devices updated. The oldest
fix in the sampled snapshots was 10,041 ms old. The load client measures
loopback response time including download, excluding browser rendering.
This figure does not include handset latency or a production TLS proxy.

For an isolated staging service, [register test vehicles and devices](devices.md).
Use a separate database and test credentials. Never send generated readings
to a passenger service. Give the worker **only** the corresponding device
tokens, never a session or operator password. Pipe a protected JSON document
to its standard input with this shape (replace every placeholder):

```json
{
  "origin":"https://gps.example.org",
  "version":"version from /api/network",
  "devices":[{"deviceId":"gps-01","routeId":"B1","token":"device token"}]
}
```

Use the bare origin without a trailing slash. A device must already belong
to the indicated route. The receiver matches its assigned vehicle and route
independently. The worker checks the catalogue version before reporting,
refuses redirects and requires HTTPS except at `http://127.0.0.1:PORT`.
By default it sends one authenticated `POST /api/telemetry` per device every ten seconds
in staggered groups. Slow requests time out after four seconds; missed
readings are dropped. The next report uses its own capture timestamp.
Stop with Ctrl+C and disable the staging devices after the run.

For [mutual TLS](deployment.md#mutual-tls-for-gps-hardware), enable the
separate GPS listener and point the worker at its certificate-protected
HTTPS hostname. The base proxy allows `GET /api/network` and
`POST /api/telemetry` there. On the worker host, set `GPS_CERT` and
`GPS_KEY` to paths to the worker's PEM certificate chain and private key.
Set `GPS_CA` for a private server CA. Restrict file access to the worker
account and rotate the client certificate separately from device tokens.
One worker certificate identifies that gateway; each report still needs its
own bearer token. The [foreground phone](tracker.md) uses the public HTTPS
origin and short-lived pairing credentials.

For a native sender rehearsal, [enable gRPC](deployment.md#enable-grpc-for-trackers)
and set `GPS_TRANSPORT=grpc` on the **standalone worker**. Keep the
certificate settings and HTTPS origin above. The worker still reads
the catalogue over HTTPS, then opens one `Track` stream per device,
grouping up to 64 streams per gRPC client. It waits for a matching
receipt, discards missed readings and opens a fresh stream on a later
tick if the connection drops. It never downgrades to JSON on error.
An authentication refusal stops that device's uploads. Verify its
assignment and restart the worker with the current credential.
Use `GPS_TRANSPORT=json` or omit the setting for HTTP senders. Local
practice, demo and the browser tracker continue to use JSON.

## Public web preview

`bun run build:pages` builds `dist/pages/aayo/` for the
[rider site](https://shreyam1008.github.io/aayo/). The official preview
serves only that directory at `/aayo/`. [Permission](../LICENSE) is required
to publish a separate copy. The English and Nepali guides, sitemap, public labels and
catalogue are static files. The browser runs the same variable-speed route
model in a worker. Traffic summaries use recent readings from that tab.
Positions can differ between sessions. There is no shared backend on Pages.
The contribution form downloads a draft locally; it cannot send reports.
Open the map before saving the offline package and bookmark the planner
link for offline use. Precise pin coordinates stay out of URLs and saved trips.
After building, run `bun run test:pages` with Playwright Chromium installed.
A [local Bun server](../tools/pages-preview.ts) serves `/aayo/` on loopback
for checks of the hosted paths, roster, draft form and offline trips at
phone and desktop widths.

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
   on physical devices. Verify the [mapped walks](geography.md#walking-paths)
   against actual crossings, steps and entrances. Check the straight-line
   fallback in areas where paths are missing.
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
