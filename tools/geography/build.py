# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium==4.2.0", "shapely==2.1.2", "numpy==2.3.5"]
# ///
"""Build the Kathmandu display layers. See docs/geography.md for source and licence."""

import hashlib
import json
from pathlib import Path
import sys

import osmium
import shapely as geo

from check import check

SOURCE_SHA256 = "c90d8c81a7c0b57a7220799fddcd4b90f6c0597c13034b9f2eb5653353aa7bd0"
BOUNDS = [85.23, 27.615, 85.46, 27.79]
BOX = geo.box(*BOUNDS)
OUTPUT = Path(__file__).resolve().parents[2] / "frontend/public/valley.json"
AREA_TAGS = {
    "water": [("natural", "water"), ("waterway", "riverbank")],
    "parks": [
        ("natural", "wood"), ("natural", "grassland"), ("natural", "scrub"),
        ("landuse", "forest"), ("landuse", "grass"), ("landuse", "meadow"),
        ("leisure", "park"), ("leisure", "garden"), ("leisure", "golf_course"),
        ("leisure", "pitch"), ("leisure", "recreation_ground"),
    ],
    "airport": [("aeroway", "aerodrome")],
}
ROAD_TAGS = {
    "major": ["motorway", "trunk"],
    "primary": ["primary"],
    "secondary": ["secondary", "tertiary"],
    "local": ["unclassified", "residential", "living_street"],
}


def features(source):
    tags = [tag for group in AREA_TAGS.values() for tag in group]
    tags += [("highway", h + suffix) for group in ROAD_TAGS.values()
             for h in group for suffix in ("", "_link")]
    tags += [("waterway", kind) for kind in ("river", "stream")]
    tags += [("place", kind) for kind in ("city", "town", "village", "suburb",
                                         "quarter", "neighbourhood", "locality")]
    tags += [("amenity", kind) for kind in ("hospital", "university", "place_of_worship")]
    tags += [("tourism", "attraction"), ("historic", "monument")]
    objects = osmium.FileProcessor(source).with_areas(
        osmium.filter.TagFilter(*tags)
    ).with_filter(osmium.filter.TagFilter(*tags))
    factory = osmium.geom.WKBFactory()
    for obj in objects:
        if obj.is_node():
            if geo.contains_xy(BOX, obj.location.lon, obj.location.lat):
                yield dict(obj.tags), geo.Point(obj.location.lon, obj.location.lat)
            continue
        if obj.is_way():
            if not ("highway" in obj.tags or "waterway" in obj.tags):
                continue
            nodes = obj.nodes
        elif obj.is_area():
            nodes = next(iter(obj.outer_rings()), None)
        else:
            continue
        # Coarse rejection before converting geometry for the entire country.
        if not nodes or not nodes[0].location.valid():
            continue
        if not (84.9 < nodes[0].lon < 85.8 and 27.3 < nodes[0].lat < 28.1):
            continue
        make = factory.create_linestring if obj.is_way() else factory.create_multipolygon
        try:
            shape = geo.from_wkb(make(obj))
        except (RuntimeError, osmium.InvalidLocationError):
            continue
        if shape.intersects(BOX):
            if not shape.is_valid:
                shape = geo.make_valid(shape)
            yield dict(obj.tags), shape.intersection(BOX)


def parts(shape, kind):
    if shape.is_empty:
        return
    if isinstance(shape, kind):
        yield shape
    elif hasattr(shape, "geoms"):
        for part in shape.geoms:
            yield from parts(part, kind)


def coords(line):
    return [[round(x, 4), round(y, 4)] for x, y in line.coords]


def lines(shapes, minimum, tolerance):
    # Reconnect ways split by OSM tags before measuring and simplifying.
    merged = geo.line_merge(geo.MultiLineString(shapes))
    result = []
    for line in parts(merged, geo.LineString):
        if line.length < minimum:
            continue
        simple = geo.set_precision(line.simplify(tolerance), 0.0001)
        if not simple.is_empty:
            result.append(coords(simple))
    return result


def areas(shapes, minimum):
    result = []
    for polygon in parts(geo.union_all(shapes), geo.Polygon):
        if polygon.area < minimum:
            continue
        simple = geo.set_precision(polygon.simplify(0.00009), 0.0001)
        for piece in parts(simple, geo.Polygon):
            result.append(coords(piece.exterior))
    return result


# Source names in display priority order. Use place nodes for settlements and
# polygon centroids for landmarks (there is also a Pashupatinath in Bhaktapur).
NAMES = {
    "city": ["Kathmandu", "Lalitpur", "Bhaktapur"],
    "airport": ["Tribhuvan International Airport"],
    "district": [
        "Kirtipur", "Budhanilkantha", "Madhyapur Thimi", "Kalanki", "Baudha",
        "Koteshwar", "Thamel", "Balaju", "Baneshwar", "Chandragiri", "Tokha",
        "Nagarjun", "Tarakeshwar", "Gokarneshwar", "Changunarayan", "Lubhu",
        "Suryabinayak", "Satdobato", "Gongabu", "Chabahil", "Mulpani",
    ],
    "landmark": [
        "Pashupatinath Temple", "Swayambhunath", "Tribhuvan University",
        "Patan Hospital", "Bir Hospital", "TU Teaching Hospital",
        "Basantapur Durbar Square", "Patan Durbar Square",
    ],
    "place": [
        "Jawalakhel", "Baluwatar", "Lazimpat", "Maharajganj", "Sukedhara",
        "Sitapaila", "Balkhu", "Kalimati", "Tripureshwar", "Gyaneshwar",
        "Sinamangal", "Imadol", "Hattiban", "Bungamati", "Dhapakhel",
        "Sainbu", "Sunakothi", "Harisiddhi", "Taudaha", "Chobhar", "Panga",
        "Macchegaon", "Satungal", "Naya Naikap", "Goldhunga", "Jitpur Phedi",
        "Baniyatar", "Basundhara", "Sundarijal", "Bhadrabas", "Gagalphedi",
        "Duwakot", "Jhaukhel", "Chhaling", "Jagati", "Sano Thimi", "Kaushaltar",
        "Balkot", "Lamatar", "Siddhipur", "Thaiba", "Khokana", "Kuleshwar",
        "Samakhushi", "Banasthali", "Chhauni", "Saraswatikhel", "Katunje",
    ],
}


def labels(items):
    locations = {}
    for tags, shape in items:
        name = tags.get("name:en", tags.get("name"))
        if name in ("Mulpani", "Kalimati") and tags.get("place") != "suburb":
            continue  # Prefer the suburb to smaller, identically named places.
        if shape.geom_type == "Point" and (tags.get("place") or name == "Patan Durbar Square"):
            locations.setdefault(name, shape)
        elif shape.area and (name in NAMES["airport"] or name in NAMES["landmark"]):
            locations[name] = shape.centroid
    result = []
    for kind, names in NAMES.items():
        for name in names:
            p = locations[name]
            result.append({"name": "Boudha" if name == "Baudha" else name,
                           "lon": round(p.x, 4), "lat": round(p.y, 4), "kind": kind})
    return result


def build(items):
    roads = {key: [] for key in ROAD_TAGS}
    polygons = {key: [] for key in AREA_TAGS}
    rivers, streams = [], []
    for tags, shape in items:
        if shape.geom_type in ("LineString", "MultiLineString", "GeometryCollection"):
            highway = tags.get("highway", "").removesuffix("_link")
            for key, values in ROAD_TAGS.items():
                if highway in values and tags.get("area") != "yes":
                    roads[key].extend(parts(shape, geo.LineString))
            if tags.get("waterway") in ("river", "stream"):
                target = rivers if tags["waterway"] == "river" else streams
                target.extend(parts(shape, geo.LineString))
        for key, values in AREA_TAGS.items():
            if any(tags.get(k) == v for k, v in values):
                polygons[key].extend(parts(shape, geo.Polygon))

    return {
        "bounds": BOUNDS,
        "roads": {key: lines(group, 0.0004 if key == "local" else 0, 0.00006)
                  for key, group in roads.items()},
        "rivers": lines(rivers, 0, 0.00008) + lines(streams, 0.006, 0.00012),
        "water": areas(polygons["water"], 0.00000015),
        "parks": areas(polygons["parks"], 0.0000005),
        "airport": areas(polygons["airport"], 0),
        "labels": labels(items),
    }


if __name__ == "__main__":
    if len(sys.argv) != 2 or not __debug__:
        raise SystemExit("Usage: uv run tools/geography/build.py nepal-260101.osm.pbf")
    source = Path(sys.argv[1])
    with source.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != SOURCE_SHA256:
            raise SystemExit("Expected the 2026-01-01 Geofabrik Nepal extract")
    data = build(list(features(source)))
    raw = (json.dumps(data, separators=(",", ":")) + "\n").encode()
    check(raw)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(raw)
