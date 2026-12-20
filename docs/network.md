# Greater Kathmandu Valley pilot network

**Illustrative, non-official data for testing.** These 24 bidirectional corridors and 145
stop areas are a simulation. No operator has confirmed the routes, boarding points,
vehicle types, fares or travel times. Do not use them to plan a real journey.

The nine lines serving Ratna Park share `ratna-park`. B1 runs east through
Maitighar, New Baneshwor and Koteshwor to Bhaktapur. B4–B6 cover overlapping
sections of Ring Road. For example, a simulated rider from Kirtipur can change
from M1 to B4 at Balkhu to reach Tribhuvan Airport. Only shared stop IDs
permit transfers; crossing lines alone do not.

Each stop marks one representative road point for both directions. Tribhuvan
Airport is on Ring Road by the entrance, Gongabu is by the New Bus Park,
Patan refers to the hospital area, and Bhaktapur is on the approach from
Suryabinayak. Coordinates are WGS84 `[longitude, latitude]`. Reverse the
ordered stops and shape together for the return trip.

## Valley connections

The pilot covers selected approaches to the valley and its urban centres within
the map bounds `[85.17, 27.54, 85.53, 27.83]` (west, south, east, north).
There are 59 stops shared by at least two lines. Each of the ten outer corridors
connects directly to the original network:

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
  Suryabinayak, Jagati and Sanga along the longer Dhulikhel corridor (B9).
- [2989021](https://www.openstreetmap.org/relation/2989021) includes Lagankhel,
  Satdobato, Bajra Barahi and Chapagaun (part of B11). Continuing via Charghare
  to Tika Bhairab is a pilot choice.
- [3102120](https://www.openstreetmap.org/relation/3102120) includes Lagankhel,
  Imadol, Lubhu and Lamatar (S3).

These are geographic cross-checks. The generator does not import relation
geometry, stop order or service information. Line codes, sequences, operating
modes, colours, fares and speeds are pilot choices. The linked OSM records can
change and do not confirm current service.

## Editing and rebuilding

- `tools/routes/stops.csv` contains stable IDs, curated English and Nepali
  names, and search points based on mapped stops, junctions and localities.
  Adjust search points to select a through road at divided junctions.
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
Only the generated TypeScript is needed at runtime.
