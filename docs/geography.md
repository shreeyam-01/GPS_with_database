# Greater Kathmandu Valley map data

**[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The data in `frontend/public/valley.json`, `frontend/public/streets.json`
and their encoded copies in the web build form a derivative database distributed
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
JSON. The build creates the road tiles locally. No third-party map service
or API key is required.

From the repository root, with `uv` and an existing extract:

```sh
uv run tools/geography/build.py .artifacts/routes/2026-12-20/nepal-260101.osm.pbf
python3 tools/geography/check.py
```

If needed, download the [exact PBF](https://download.geofabrik.de/asia/nepal/nepal-260101.osm.pbf)
(~408 MB) and substitute its path above. The generator reads it without
modification and verifies its SHA-256 before extracting features.

The final command also works offline on the checked-in JSON with Python 3.12
and the standard library. It checks the schema, bounds, path lengths, polygon
closure, named roads, selected landmark and town positions, nearby road
coverage and size budgets. The base must fit 3,500,000 bytes raw and 650,000
bytes gzip; detail must fit 1,000,000 bytes gzip.

Linux, Python 3.12 and pinned wheels (GEOS 3.13.1), gzip level 9:

| Asset | Raw bytes | Gzip bytes | SHA-256 |
| --- | ---: | ---: | --- |
| `valley.json` | 2,631,149 | 641,138 | `2d821170e5d5bd7fef25a7958a17cfd5b51bbca1d00563e87ed3d87fe4e58388` |
| `streets.json` | 2,826,796 | 688,293 | `b4c2345a591ce973cfc543b6271de0c16c7faaf726a5bc52321724c67bd7a6a9` |

## Downloads and browser delivery

The service information dialog links to `/valley.json` and `/streets.json`.
These files contain the original absolute coordinates and are suitable for
reuse. For display, the [Vite plugin](../frontend/map-assets.ts) builds two
indexes and 60 road tiles. Each map JSON URL under `/assets/` includes the
first 16 hex digits of the file's SHA-256. After changing the data, restart
Vite in development or rebuild the website and restart the compiled server.

| File | Contents |
| --- | --- |
| `valley-<hash>.json` | Main roads, land, water, labels and the local road index. The `roads.local` array is empty here. |
| `local-<hash>.json` | One of 30 groups covering the 14,710 local roads. |
| `streets-<hash>.json` | Additional road labels and the detail index. |
| `detail-<hash>.json` | One of 30 groups covering 23,455 more paths at street zoom. |

The [tile builder](../frontend/src/map/tiles.ts) groups whole paths by the
8 km square containing their first vertex. Squares are centred on multiples
of 8 km in the [map's local plane](../frontend/src/map/viewport.ts), where
`[85.325, 27.7]` is the origin, x increases east and y increases south.
Each index entry gives a tile URL and the bounds of **all its vertices**,
rounded outwards to metres. Bounds can overlap. The [street renderer](../frontend/src/map/useStreets.ts)
selects every tile intersecting the buffered canvas, allowing a further
10 CSS pixels for strokes at its edges. This includes roads starting outside
the canvas.

The [encoder](../frontend/src/map/coordinates.ts) starts longitude and
latitude counters at zero for each tile or overview group (each road class,
`rivers`, `parks`, `airport`, `water`). Each path becomes a flat array of
alternating coordinate differences in units of 0.00001°. Carry both counters
across paths within a group, but start a new line when drawing each path.
The build rejects coordinates that lose precision.

The [round-trip tests](../frontend/src/map/coordinates.test.ts) compare all
decoded paths and labels to the source at JSON precision, allowing whole
roads to change order. They check each tile's extent, the content hashes and
the [transfer budgets](performance.md#bytes-over-http): under 110,000 bytes
for the overview and 750,000 for the complete set. With Bun 1.5.0 the
respective sizes are 107,940 and 743,673 bytes. A separate check samples
both [routes beyond Banepa](network.md#beyond-banepa) at most 10 m apart,
including between bends. Each sample must be within 15 m of a sample on
a displayed trunk or primary road.

## Drawing conventions

Coordinates are absolute WGS84 `[longitude, latitude]` pairs inside
`[85.17, 27.54, 85.57, 27.83]` (west, south, east, north). Draw each path
separately. Fill the `parks`, `airport` and `water` exterior rings, stroke
`rivers`, then stroke roads from `local` through `secondary`, `primary` and
`major`. Give higher-priority labels room and suppress collisions at runtime.
The first 204 labels identify places and landmarks. `district` is a display rank
for prominent towns and neighborhoods, independent of administrative status.
Display aliases include Boudha (Baudha), Sankhu (Shankharapur town node)
and Sanga (Nasikasthan Sanga). Godawari uses the suburb near the botanical
garden. `Budhanilkantha` marks the town; its temple has a separate anchor.
In Kavrepalanchok the Panauti label uses the `Paunauti` town node. The
Dhulikhel and Banepa labels use the settlement centres. Kathmandu University
uses the largest of the mapped campus parcels. These anchors differ from
the pilot stop locations along the roads.

Roads include links with their parent class: `major` covers trunk and motorway,
`primary` covers primary, `secondary` combines secondary and tertiary, and
`local` includes unclassified roads, residential roads and living streets.
After merging connected ways, the base keeps local paths longer than about
65 m in the two urban areas and 135 m outside them. The urban areas cover
central Kathmandu Valley and `[85.51, 27.58, 85.56, 27.64]` around Banepa,
Panauti and Dhulikhel. Main and local roads use a simplification tolerance
of about 6 m there and 12 m elsewhere. For minor paths these tolerances
are about 2.5 m and 4 m. `rivers` also includes longer streams.

## Mobile loading and labels

- The browser draws the overview first. It requests local roads above
  0.038 CSS pixels per metre. A road label takes the form
  `{"kind":"road","name":"Durbar Marg","lon":85.31764,"lat":27.71163,"angle":-82.6}`.
  There are 329 main road anchors. Names repeat along long roads. Use the
  position as part of each key and check for label collisions.
- Main road names appear from 0.115 CSS pixels per metre, about Web
  Mercator zoom 14 with a 256 CSS pixel world at zoom 0.
  `angle` is degrees clockwise from horizontal on a north-up screen, kept
  within ±90° for readable text. Center text at the anchor; for Canvas use
  `rotate(angle * Math.PI / 180)` after translating to the projected point.
- Fetch the detail index around zoom 16 (0.46 CSS pixels per metre here,
  or an 848 m span on a 390 px phone). Its `labels` array contains 1,503 road
  anchors. Keep the overview loaded. Stroke detail beneath local roads; show
  minor names at 0.8 CSS pixels per metre, around zoom 17. Some names refer
  to local roads whose geometry is already loaded.

The renderer batches nearby paths in 800 m cells and skips cells outside
the canvas. TanStack Query caches the decoded paths for a return pan.
A failed tile can retry when it re-enters view. The [gesture measurements](performance.md#map-gestures)
show when the browser reuses the current drawing and when it redraws.

Road coordinates are rounded to 0.00001° (roughly 1 m), water and green areas
to 0.0001° (roughly 10 m). Simplification introduces additional error. Small
features and polygon holes are omitted. `parks` includes
woodland, scrub, grass and recreation areas, so green shading does not imply
public access. Green areas over roughly 27 ha use a coarser boundary
tolerance of about 35 m to limit overview size. Detail mixes short streets,
service lanes, tracks, paths, steps and pedestrian ways. It does not encode
vehicle access. There are no building footprints or elevation layers. Use
separate data for routing.
