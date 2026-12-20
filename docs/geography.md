# Kathmandu Valley map data

**[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The data in `frontend/public/valley.json` is a derivative database distributed
under the [Open Database License 1.0 (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/).**
This notice applies to the map data independently of the application's code license.

Show **© OpenStreetMap contributors** visibly on the map, linking to
<https://www.openstreetmap.org/copyright>. Preserve the credit and license
notice when redistributing the data. Keep the machine-readable derivative
database publicly available under the ODbL when publishing maps based on it;
the app can serve the JSON itself. See the [OSMF attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines).

## Rebuild

Use the archived 1 January 2026 [Geofabrik Nepal extract](https://download.geofabrik.de/asia/nepal.html)
so the input stays fixed across builds. The browser needs only the resulting
JSON. No tile service, API key or application dependency is involved.

From the repository root, with `curl` and `uv`:

```sh
d=".artifacts/geography/$(date +%F)"
mkdir -p "$d"
curl -fL https://download.geofabrik.de/asia/nepal/nepal-260101.osm.pbf -o "$d/nepal-260101.osm.pbf"
uv run tools/geography/build.py "$d/nepal-260101.osm.pbf"
python3 tools/geography/check.py
```

The final command also works offline on the checked-in JSON with Python 3.12
and the standard library. It checks the schema, bounds, path lengths, polygon
closure, label coverage and budgets of 1,800,000 bytes raw and 400,000 bytes
with gzip level 9. The source PBF (~408 MB) is disposable.

`build.py` verifies the source SHA-256 before reading any features. On Linux
with Python 3.12 and the pinned wheels (GEOS 3.13.1), the JSON is 1,661,384
bytes (329,948 gzip), SHA-256
`32a65d007022b4f7d105e025ac248940e624b865fa9981f26f6532cd8feec3cd`.

## Drawing conventions

Coordinates are absolute WGS84 `[longitude, latitude]` pairs inside
`[85.23, 27.615, 85.46, 27.79]` (west, south, east, north). Draw each path
separately. Fill the `parks`, `airport` and `water` exterior rings, stroke
`rivers`, then stroke roads from `local` through `secondary`, `primary` and
`major`. Give higher-priority labels room and suppress collisions at runtime.
The 81 labels are ordered by display priority. `district` is a display rank
for prominent towns and neighborhoods, independent of administrative status.
The English spelling “Boudha” corresponds to the OSM place node “Baudha”.

Roads include links with their parent class: `major` covers trunk and motorway,
`primary` covers primary, `secondary` combines secondary and tertiary, and
`local` includes unclassified roads, residential roads and living streets
of roughly 40 m or longer after joining consecutive ways. `rivers` also
includes longer streams.

The asset is generalized for display. Coordinates are rounded to 0.0001°
(roughly 10 m); small features and polygon holes are omitted. `parks` includes
woodland, scrub, grass and recreation areas, so green shading does not imply
public access. There is no elevation layer. Use separate data for routing.
