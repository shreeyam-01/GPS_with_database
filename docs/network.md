# Greater Kathmandu Valley pilot network

**Illustrative, non-official data for testing.** These 42 bidirectional corridors and 209
stop areas are a simulation. No operator has confirmed the routes, boarding points,
vehicle types, fares or travel times. Do not use them to plan a real journey.

The 17 lines serving Ratna Park share `ratna-park`. B1 runs east through
Maitighar, New Baneshwor and Koteshwor to Bhaktapur. B4–B6 cover overlapping
sections of Ring Road. For example, a simulated rider from Kirtipur can change
from M1 to B4 at Balkhu to reach Tribhuvan Airport. Only shared stop IDs
permit transfers; crossing lines alone do not.

Each stop marks one representative road point for both directions. Tribhuvan
Airport is on Ring Road by the entrance, Gongabu is by the New Bus Park,
Patan refers to the hospital area, and Bhaktapur is on the approach from
Suryabinayak. Coordinates are WGS84 `[longitude, latitude]`. Reverse the
ordered stops and shape together for the return trip.

## Local practice corridors

The [shared local service](simulation.md#shared-local-service) adds six
bidirectional lines and one stop area to the pilot, bringing the total to
**48 lines and 210 stops**. The public preview and standalone demo retain
the 42-line pilot. The [corridor builder](../backend/src/corridors.ts)
joins existing road shapes at common stops. Local identifiers, fleet mix,
intervals, fares and both directions of service are examples.

| Code | Endpoints | Basis for the example |
| --- | --- | --- |
| J1 | Lagankhel – Gongabu Bus Park | [Sajha short route 1](https://sajhayatayat.com.np/short-routes/), via Pulchowk, Jamal and Maharajgunj |
| J2 | Lagankhel – Budhanilkantha | Sajha short route 2, via Jamal and Hattigauda |
| J4 | Lamatar – Ratna Park | Sajha short route 4, via Lubhu, Gwarko and Lagankhel |
| M10 | Ratna Park – Thankot | OSM microbus relations [2988835](https://www.openstreetmap.org/relation/2988835) and [2988836](https://www.openstreetmap.org/relation/2988836) |
| T3 | Koteshwor – Ratna Park | OSM tempo relation [2277212](https://www.openstreetmap.org/relation/2277212) |
| S11 | Ratna Park – Kamal Binayak | OSM bus relation [2909799](https://www.openstreetmap.org/relation/2909799), tagged Bhaktapur Minibus Samiti |

Sajha describes itself as a cooperative public transport organisation.
The published list also names Godawari–Ratna Park and Lele–Jamal
(similar endpoints to B18 and B17), Thankot–Airport, Thankot–Budhanilkantha
and Bungamati–Jamal. No operator feed, separate government-operated
timetable or current dispatch for these corridors was verified. See also
the [municipal night service announcement](fares.md#night-service).

Published sequences and the examples differ. For instance J1 and J2 use
the pilot's Thapathali–Sundhara section and omit stops such as Harihar
Bhawan. J4 takes the shorter NAC–Ratna Park approach. M10 uses
`kalanki-junction`, separate from the Ring Road stop, so the model cannot
silently transfer riders across the junction. Field-check entrances,
one-way streets, actual stopping places and each direction before use.

Across Nepal, the [1 January 2026 extract](geography.md#rebuild) contains
55 `route=bus`, 11 `route=microbus` and nine `route=tempo` relations, including
[Ratna Park–Panauti](https://www.openstreetmap.org/relation/2988891) and
[Ratna Park–Dhulikhel](https://www.openstreetmap.org/relation/2988993).
Relations may cover a single direction, overlap or be obsolete. These are
historical references. The number of operating routes remains unverified.

## Where to board

A **route** fixes the vehicle type, path, stop order and terminals. A vehicle
serves one route at a time. A **stop area** is a place riders recognise.
Several bays on different roads can share a single area. For example, search
`Naya Baneshwar` or `नयाँ बानेश्वर`, then select **Where to board**.
**Old Baneshwor** is a different area. At New Baneshwor the pilot shows
both directions for five lines:

| Pilot bus | Sign towards Tinkune | Next stop | Sign on the return | Next stop |
| --- | --- | --- | --- | --- |
| B1 | Bhaktapur | Shantinagar | Ratna Park | Babar Mahal |
| B12 | Banepa Tindobato | Minbhawan | Ratna Park | Buddhanagar |
| B15 | Tribhuvan Airport | Minbhawan | Kalanki | Buddhanagar |
| B20 | Panauti | Minbhawan | Ratna Park | Buddhanagar |
| B21 | Dhulikhel | Minbhawan | Ratna Park | Buddhanagar |

For **Buddhanagar**, the Ratna Park sign alone is ambiguous. B12 calls
there and B1 skips it. Choose **Where to? → Buddhanagar** to see B12,
B15, B20 and B21 with their individual departures. Check the sign and next stop on
each ride in **Plan trip**. Confirm the actual bay with the operator.

The distinction matters in Kathmandu:

- [Sajha Yatayat's published corridors](https://sajhayatayat.com.np/short-routes/)
  list termini and intermediate places. For example, route 5 includes Naya
  Baneshwar. The operator also describes [two night routes, a change at
  New Road and tracking in Sajha Plus](https://sajhayatayat.com.np/sajha-yatayat-night-buses-safer-smarter-late-night-travel/).
  Its April 2026 announcement gives service hours of 8–11 pm. Check current
  hours with the operator. Aayo's [simulation](simulation.md#what-happens-on-the-wire)
  runs around the clock on its own example routes. It has no Sajha feed.
- The [2013 World Bank field study, pp. 16, 22 and 28 of the PDF](https://documents1.worldbank.org/curated/en/558581468053931803/pdf/860850WP0Final0Box382164B000PUBLIC0.pdf#page=16)
  describes variation in stopping practices. Nepal's Department of Transport
  Management [decisions of 3 Poush 2083, items 2 and 7](https://www.dotm.gov.np/content/138/decisions-regarding-making-public-transport-services-safe-/)
  call for designated routes and stops, approved timetables and clear
  route and destination information at bus stops. Check the operator's
  timetable separately. Aayo estimates times from vehicle reports.
- Valley Traffic Police guidance
  for [drivers](https://traffic.nepalpolice.gov.np/notices/48/) and
  [riders](https://traffic.nepalpolice.gov.np/notices/50/) calls for marked
  bus boxes, no unscheduled stops and boarding only after the vehicle stops.
  Aayo never infers permission to board between stops from a vehicle's type.
  This follows the distinction between a stop and `continuous_pickup` in
  the [GTFS reference](https://gtfs.org/documentation/schedule/reference/#routestxt).
- **Mapped stop nearby** means the January extract has a qualifying transport
  node within 100 m of the pin (189 areas). The other 20 say **Approximate
  stop area**. Neither establishes service or the boarding side. For example,
  [New Baneshwar Chowk](https://www.openstreetmap.org/node/8777125098) is
  about 39 m from the pilot pin. A `stop_position` can be in the road.
  Use posted signs and operator directions, never the pin as a place to stand.

### Give riders directions

In a [catalogue](#supply-an-operator-catalogue), stops can have `aliases` (1–12
distinct search names, each up to 80 characters) and a positive integer
`nearbyNode` (OSM node ID). Remove outdated references when moving a stop.
Each route may have a `boarding` array. This **fictional** example shows
two entries for B1; supply surveyed instructions and coordinates for service:

```json
[
  {
    "stopId": "new-baneshwor", "direction": 1, "kind": "fixed",
    "note": "Use the marked east bay next to the shelter.",
    "noteNe": "प्रतीक्षालय छेउको पूर्वतर्फको तोकिएको बिसौनी प्रयोग गर्नुहोस्।",
    "point": [85.3357, 27.6883]
  },
  {
    "stopId": "new-baneshwor", "direction": -1, "kind": "request",
    "note": "Ask the conductor before arrival. Use the marked west bay.",
    "noteNe": "पुग्नुअघि सहचालकलाई भन्नुहोस्। पश्चिमतर्फको तोकिएको बिसौनी प्रयोग गर्नुहोस्।"
  }
]
```

Use `1` for travel in listed order and `-1` for reverse. Include at most one
entry per departing direction per stop, with instructions in both languages
(1–160 characters each). `fixed` is a designated stop; `request` requires
the agreed signal or arrangement **at that stop**. Both use the same modelled
dwell. An optional `point` within 250 m of the area shows the specific bay on
a close-up map. It does not move the vehicle shape or change the four-minute
transfer allowance. Check walking paths and safe crossings in the field.
Omit the entry if the operator cannot confirm it. The server validates
references and distances; it cannot verify a claim about a bay.

### Check a boarding area in the field

At a junction such as New Baneshwor, have an observer and an authorized
operator representative check each **route and direction** separately.
Leave the driver free to drive. Record the following for each direction:

| Check | What to record |
| --- | --- |
| Service | Date, operator, public route name, vehicle type, destination sign, next stop and published service hours. |
| Boarding | Signed bay or landmark, coordinates of the waiting area, and whether the operator requires a request there. |
| Directions | A short instruction in both languages. Include a safe way to distinguish the other side of the road. |
| Connections | Time to walk from the arrival bay to the next boarding bay, including a safe crossing. Flag any connection where four minutes is too short. |

Check the return journey independently. A [Kathmandu Valley routing
study by Mehta et al. (2026)](https://www.nepjol.info/index.php/ajri/article/view/99251)
describes stops close together on opposite sides of a road and one-way
loops on Ring Road. Its survey of 55 bus routes excluded microbuses,
tempos and some smaller operators (pp. 60, 63). Verify those services
separately, especially near the edge of the Valley.

Check the notes against **Where to board** on a phone in both languages.
For the return trip, swap stops and check the sign again. If a vehicle
stops somewhere unexpected, ask the operator to resolve the discrepancy
before publishing instructions. A single pickup or a stationary GPS
reading cannot establish an authorized stop.

## Valley connections

The pilot covers selected approaches to the valley and its urban centres.
The street map spans `[85.17, 27.54, 85.57, 27.83]` (west, south, east,
north). The outermost stop areas are Pipalmod, Lele, Dhulikhel and
Shivapuri Park respectively. Some roads reach well past the last listed
stop. There is no implied service between corridors or beyond their
terminals. Eastern examples include Nagarkot and two corridors through
Banepa in Kavrepalanchok.

Open **Routes → Coverage** for the paths and 44 distinct terminals. The
vehicle type filter also applies to this map. **All** lists terminal names
alphabetically. The pilot's compass groups them by direction from Ratna
Park, farthest first by straight-line distance. It is a way to browse the
network, independent of the direction a vehicle is travelling. Selecting a
terminal opens its departure board. This works before any GPS reports arrive.

**Browse route ends** after an unsuccessful search keeps the other end of
a planned trip and labels direct options. For example, from New Baneshwor,
trying `Dolalghat` and opening **East** offers Dhulikhel on B21.
Arranging travel beyond the terminal is up to the rider. The map and list
come from the loaded catalogue; operator catalogues omit the pilot compass.

There are 119 areas shared by at least two lines. Each of the following
corridors connects directly to one of the first 14 lines, even when a
closer interchange is available. For example, to get from New Baneshwor
to Nagarkot, take B1, B12, B20 or B21 to Suryabinayak and change to S6.

| Line | Corridor | Example transfer |
| --- | --- | --- |
| B7 | Kalanki – Naikap – Satungal – Thankot | S2 at Kalanki |
| B8 | Chabahil – Boudha – Jorpati – Danchhi – Sankhu | B3 at Jorpati |
| B9 | Koteshwor – Thimi – Suryabinayak – Jagati – Sanga | B1 at Koteshwor |
| B10 | Lagankhel – Satdobato – Harisiddhi – Godawari | T1 at Lagankhel |
| B11 | Lagankhel – Sunakothi – Thecho – Chapagaun – Tika Bhairab | B4 at Satdobato |
| S3 | Lagankhel – Gwarko – Imadol – Lubhu – Lamatar | M3 at Lagankhel |
| S4 | Koteshwor – Jadibuti – Sano Thimi – Bode | B1 at Jadibuti |
| S5 | Suryabinayak – Jagati – Kamal Binayak – Changu Narayan | B1 at Suryabinayak |
| M5 | Gongabu – Basundhara – Dhapasi – Tokha | M2 at Gongabu |
| M6 | Chabahil – Saat Tale – Kapan – Aakashdhara | B5 at Chabahil |
| B12 | Ratna Park – New Baneshwor – Koteshwor – Sanga – Banepa Tindobato | B4 at Koteshwor |
| B13 | Ratna Park – Old Baneshwor – Chabahil – Gokarna – Sundarijal | B5 at Chabahil |
| B14 | Ratna Park – NAC – Balkhu – Chobhar Gate – Taudaha – Pharping | B4 at Balkhu |
| B15 | Kalanki – Maitighar – New Baneshwor – Tinkune – Tribhuvan Airport | T1 at Maitighar |
| B16 | Thankot – Kalanki – Balaju – Maharajgunj – Budhanilkantha – Shivapuri Park | M2 at Balaju |
| B17 | Jamal – NAC – Lagankhel – Chapagaun – Tika Bhairab – Lele | M3 at Lagankhel |
| B18 | Ratna Park – NAC – Lagankhel – Satdobato – Godawari | B4 at Satdobato |
| B19 | Kalanki – Thankot – Nagdhunga – Pipalmod | S2 at Kalanki |
| S6 | Suryabinayak – Kamal Binayak – Kharipati – Telkot – Nagarkot | B1 at Suryabinayak |
| S7 | Ekantakuna – Nakkhu – Bhaisepati – Chhampi – Tika Bhairab | B4 at Ekantakuna |
| S8 | Gongabu – Balaju – Mudkhu – Tinpiple | M2 at Balaju |
| S9 | Jorpati – Danchhi – Sankhu – Pauwa – Pangrebas | B3 at Jorpati |
| S10 | Ratna Park – Balkhu – Kirtipur – Bhatkepati | B4 at Balkhu |
| M7 | Gongabu – Balaju – Sesmati – Dhakaltar – Kavresthali | B6 at Gongabu |
| M8 | Kalanki – Naikap – Satungal – Matatirtha | B4 at Kalanki |
| M9 | Ratna Park – Lainchaur – Balaju – Phutung School | B6 at Balaju |
| B20 | Ratna Park – Koteshwor – Banepa – Khadpu – Subbagaun – Panauti | B4 at Koteshwor |
| B21 | Ratna Park – Koteshwor – Banepa – Budol – 28 Kilo – Dhulikhel | B4 at Koteshwor |

The 16 additions from B12 through M9 retain the first 24 routes' paths and
all 145 previous stop coordinates. Of the 47 added areas, Nayapati,
Taudaha, Chalnakhel, Bhaisepati and Mudkhu use road points near named
localities with no qualifying transport node within 100 m. The remaining
42 have a nearby node. Distinct areas include Bansbari in Kathmandu and
Bansbari (Bhaktapur) on S6, and two different Sorhakhutte stops.

### Beyond Banepa

From Ratna Park in Kathmandu, B12, B20 and B21 follow the same stops
and road through Sanga to **Banepa Tindobato**. B12 ends there. B20
and B21 continue together for about 540 m to **Banepa Chardobato**.
Check the destination sign before boarding at either junction:

- **B20 → Panauti (पनौती)** turns south towards Godam Chowk, Kavre IT
  Park and Khadpu. It follows the Banepa–Panauti–Khopasi road through
  Subbagaun and Thadobato to Panauti bus station (44 stops, 31.3 km
  from Ratna Park).
- **B21 → Dhulikhel (धुलिखेल)** stays on the Araniko Highway through
  Budol and 28 Kilo near the turn for KU Road. It passes the BP Highway
  junction before the Dhulikhel stop (38 stops, 29.4 km from Ratna Park).

Between Panauti and Dhulikhel the pilot offers a change at Chardobato.
Take the Ratna Park direction into Banepa and switch to the other line
outbound. Check the town when looking up Bansghari: both branches and
the highway west of Sanga have separate stops with that name.

B20 and B21 add 17 areas, all with mapped transport nodes within 100 m.
The first 40 routes keep their order, stop coordinates and shapes.

## Sources and rights

Geographic data **[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)**,
via the [Geofabrik Nepal extract](https://download.geofabrik.de/asia/nepal.html)
of 1 January 2026. The stop and route database in `tools/routes/` and
`packages/transit/src/network.ts` is distributed under the
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Retain the notice, display linked credit on maps, and make the derivative
database available under the ODbL when publicly using it. This applies to the
data independently of application code.

Road vertices and representative stop locations come from the archived extract.
Selected `route=bus` relations were checked by reading their names and member
nodes in that snapshot. Examples:

- [2988993](https://www.openstreetmap.org/relation/2988993) includes Koteshwor,
  Suryabinayak, Jagati and Sanga (part of B9) and the
  [Dhulikhel stop](https://www.openstreetmap.org/node/296340520) used for B21.
- [2989021](https://www.openstreetmap.org/relation/2989021) includes Lagankhel,
  Satdobato, Bajra Barahi and Chapagaun (part of B11). Continuing via Charghare
  to Tika Bhairab is a pilot choice.
- [3102120](https://www.openstreetmap.org/relation/3102120) includes Lagankhel,
  Imadol, Lubhu and Lamatar (S3).
- [2988891](https://www.openstreetmap.org/relation/2988891) includes Buddhanagar,
  Naya Baneshwar, Minbhawan, Sanga, Bansdol and Banepa Tindobato on a longer
  route to [Panauti](https://www.openstreetmap.org/node/558555620) (B20).
  B12 ends at [Tindobato](https://www.openstreetmap.org/node/1446092259).
  Both relations have few stop members beyond Tindobato. Intermediate
  areas use separately mapped nodes including [Chardobato](https://www.openstreetmap.org/node/11372521225),
  [Khadpu](https://www.openstreetmap.org/node/6286679650) and
  [28 Kilo](https://www.openstreetmap.org/node/6937417122).
- [2282101](https://www.openstreetmap.org/relation/2282101) links Ratna Park,
  Chabahil, Boudha, Jorpati and Sundarijal (B13).
  [2989012](https://www.openstreetmap.org/relation/2989012) includes Balkhu,
  TU Gate, Chobhar Gate and Pharping on the way towards Dakshinkali (B14).
- [3100600](https://www.openstreetmap.org/relation/3100600) includes
  Maitighar, Naya Baneshwar, Tinkune, Sinamangal and the airport (B15).
  [2301205](https://www.openstreetmap.org/relation/2301205) includes Bansbari,
  Budhanilkantha and Shivapuri Park (part of B16).
- [2988930](https://www.openstreetmap.org/relation/2988930) names Kamal
  Binayak and Nagarkot but has only one stop node in the extract. The S6
  trace uses road data and separate nodes such as [Telkot](https://www.openstreetmap.org/node/4404519011)
  and [Nagarkot](https://www.openstreetmap.org/node/317531970). Other outer
  anchors include [Pangrebas](https://www.openstreetmap.org/node/4663114289),
  [Lele](https://www.openstreetmap.org/node/2865967517),
  [Pipalmod](https://www.openstreetmap.org/node/5094137123) and
  [Kavresthali](https://www.openstreetmap.org/node/5463917121).

These are geographic cross-checks. The generator does not import relation
geometry, stop order or service information. Line codes, sequences, operating
modes, colours, fares and speeds are pilot choices. The linked OSM records can
change and do not confirm current service.

## Supply an operator catalogue

The compiled server can load a local JSON file at startup. No rebuild or database
edit is needed. Export the pilot as an editable example, keeping `source` set
to `pilot` until the service details have been verified.

```sh
mkdir -p data
dist/aayo --export-network > data/network.json
dist/aayo --check-network data/network.json
NETWORK_PATH=data/network.json dist/aayo --demo
```

Choose a new output name for each export: shell redirection overwrites an
existing file. The equivalent source commands are `bun run network:export`
and `bun run network:check data/network.json`. The checker accepts the
`NETWORK_PATH` environment variable when no file is supplied. Without either
one it checks the bundled pilot. Neither command starts the server.

A minimal example using two pilot points:

```json
{
  "source": "pilot",
  "stops": [
    {"id":"ratna-park","name":"Ratna Park","nameNe":"रत्नपार्क","point":[85.31622,27.70615]},
    {"id":"bhrikutimandap","name":"Bhrikutimandap","nameNe":"भृकुटीमण्डप","point":[85.31648,27.70213]}
  ],
  "routes": [
    {
      "id":"central-1","code":"C1","color":"#155bea","mode":"bus","fare":25,"speed":15,
      "stops":["ratna-park","bhrikutimandap"],
      "shape":[[85.31622,27.70615],[85.31648,27.70213]]
    }
  ]
}
```

- Set `source` to `operator` only for operator-supplied service data. Aayo
  displays this declaration. It cannot establish service accuracy, rights
  or provenance. The server controls whether simulation is enabled.
- Supply a UTF-8 JSON object of at most 4 MiB with the keys shown and any
  [optional boarding and search fields](#give-riders-directions).
  Use 1–128 routes and 2–2,000 stops. IDs are 2–32 ASCII letters, digits,
  `_` or `-`, starting with a letter or digit. Stop IDs, route IDs and route
  codes each have to be unique ignoring case. References use exact case.
- Provide English and Nepali names up to 80 characters. Every stop must be
  served. Use a single stop ID and coordinate pair at a shared interchange.
  All coordinates must be within the [map bounds](geography.md).
- `code` is a short displayed name (1–5 ASCII letters, digits or hyphens,
  starting with a letter or digit). Use `#RRGGBB` colors with at least
  4.5:1 contrast against white. Modes: `bus`, `micro`, `tempo`, `minibus`.
  Set a flat fare of 0–5,000 whole NPR and a typical speed of 5–80 km/h.
  Optionally include `frequency`, for example
  `{"min":10,"max":20,"note":"Weekday mornings","noteNe":"कार्यदिन बिहान"}`.
  Both minute limits are integers from 1 through 1,440, min ≤ max. Both
  descriptions are required and limited to 160 characters each. Remove
  the pilot example when the actual service pattern is unknown.
- List 2–100 distinct stops at least 60 m apart along each line. The
  bidirectional `shape` has 2–1,200 points; include each stop coordinate
  as a vertex in order, including both terminals. Trace real roads. Gaps
  over 1.2 km, retraced segments, repeated vertices and self-intersections
  are rejected. Only publish a corridor if both directions serve the same
  stops in reverse order. Splitting a one-way loop into two lines would
  offer riders return trips that do not exist. Separate platform timetables,
  one-way variants, distance fares and service calendars are outside this model.

**Changing service.** Back up the database, old catalogue and configuration.
Keep IDs stable. To retire a route, first publish a transition catalogue
containing both routes, then move vehicles in the portal. Startup fails if a
registered vehicle still references an absent line or if the replacement
line has a different vehicle type. The v5 upgrade records the type from
each vehicle's current route, so keep the catalogue unchanged on the first
start after upgrading. The server reprojects retained fixes when the route
shape changes or a legacy fix lacks a shape version. A parked receiver can
point either way. After that rematch, Aayo [waits for movement](architecture.md#returning-from-a-diversion)
before estimating departures for a vehicle last seen below 3 km/h. With
an unchanged shape it keeps the direction inferred from earlier movement,
even at rest. A catalogue version in each snapshot tells open rider tabs to refresh
before using distances on changed lines. Removed bookmarks, recent stops and
home stops are filtered from account reads; a removed mode resets to **All**.
The next preference save persists that cleanup.

Check a representative route in both directions, boarding sides, fares,
last-fix times and transfers in a rehearsal deployment. For public service,
follow the [live deployment checklist](deployment.md) and keep all required
geographic attribution and data licenses.

## Editing and rebuilding the bundled pilot

- `tools/routes/stops.csv` contains stable IDs, curated English and Nepali
  names, and search points based on mapped stops, junctions and localities.
  Adjust search points to select a through road at divided junctions.
- `tools/routes/aliases.json` supplies alternate spellings and landmarks.
  For `nearbyNode`, the generator takes the closest OSM node within 100 m
  tagged `highway=bus_stop`, `amenity=bus_station`,
  `public_transport=stop_position` or `public_transport=platform` with
  `bus=yes`. It excludes `bus=no`. The evidence is independent of route
  geometry and does not imply a particular vehicle stops there.
- `tools/routes/lines.txt` has one line per corridor: code, mode, hex color,
  sample flat fare in NPR, speed in km/h, then space-separated stop IDs.
- `tools/routes/build.py` snaps each point within 50 m to a mapped road node
  of tertiary class or higher. It joins consecutive stops by weighted shortest
  paths, preferring main roads, simplifies each leg at 0.000045° (about 5 m),
  and rounds to five decimals. Shared legs use identical bends in reverse.
  The undirected road graph ignores one-way rules, turn restrictions and
  platform differences. Shapes can follow one carriageway in both directions.

Run from the repository root with `uv` and Bun. Reuse the [map extract](geography.md)
if available. Otherwise download once:

```sh
d=".artifacts/routes/$(date +%F)"
mkdir -p "$d"
curl -fL https://download.geofabrik.de/asia/nepal/nepal-260101.osm.pbf -o "$d/nepal-260101.osm.pbf"
```

Set `pbf` to the local extract path and verify the input before rebuilding:

```sh
pbf="$d/nepal-260101.osm.pbf"
echo "c90d8c81a7c0b57a7220799fddcd4b90f6c0597c13034b9f2eb5653353aa7bd0  $pbf" | sha256sum -c -
uv run tools/routes/build.py "$pbf"
bun test packages/transit/src/network.test.ts
```

Review changed bends and junctions on the map. The tests check connectivity,
stop order, bounds and geometry; they cannot establish actual service.
Only the generated TypeScript is needed when compiling the bundled pilot.
