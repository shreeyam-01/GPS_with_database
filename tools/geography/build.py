# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium==4.2.0", "shapely==2.1.2", "numpy==2.3.5"]
# ///
"""Build the Kathmandu display layers. See docs/geography.md for source and licence."""

import hashlib
import json
from collections import defaultdict
from math import atan2, degrees, hypot
from pathlib import Path
import re
import subprocess
import sys

import osmium
import shapely as geo

SNAPSHOT = json.loads(Path(__file__).with_name("snapshot.json").read_text())
BOUNDS = SNAPSHOT["bounds"]
BOX = geo.box(*BOUNDS)
# Use city detail in both the Valley and the Banepa–Panauti–Dhulikhel area.
CORE = geo.MultiPolygon([geo.box(85.23, 27.615, 85.46, 27.79),
                         geo.box(85.51, 27.58, 85.56, 27.64)])
OUTPUT = Path(__file__).resolve().parents[2] / "frontend/public"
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
DETAIL = ["service", "pedestrian", "footway", "steps", "track", "path"]


def features(source):
    tags = [tag for group in AREA_TAGS.values() for tag in group]
    tags += [("highway", h + suffix) for group in ROAD_TAGS.values()
             for h in group for suffix in ("", "_link")]
    tags += [("highway", h) for h in DETAIL]
    tags += [("waterway", kind) for kind in ("river", "stream")]
    tags += [("place", kind) for kind in ("city", "town", "village", "suburb",
                                         "quarter", "neighbourhood", "locality", "hamlet")]
    tags += [("amenity", kind) for kind in ("hospital", "university", "place_of_worship")]
    tags += [("tourism", "attraction"), ("historic", "monument"), ("historic", "castle"),
             ("man_made", "stupa"), ("leisure", "stadium"), ("tourism", "museum"),
             ("tourism", "zoo"), ("place", "square"), ("natural", "peak")]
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


def coords(line, digits=4):
    return [[round(x, digits), round(y, digits)] for x, y in line.coords]


def merged_lines(shapes):
    # Reconnect ways split by OSM tags before measuring and simplifying.
    yield from parts(geo.line_merge(geo.MultiLineString(shapes)), geo.LineString)


def lines(shapes, minimum, tolerance):
    result = []
    for line in merged_lines(shapes):
        if line.length < minimum:
            continue
        simple = geo.set_precision(line.simplify(tolerance), 0.0001)
        if not simple.is_empty:
            result.append(coords(simple))
    return result


def road_layers(groups, detail):
    base = {key: [] for key in ROAD_TAGS}
    extra = []
    for key, group in {**groups, "detail": detail}.items():
        for line in merged_lines(group):
            core = CORE.intersects(line)
            minor = key == "detail" or (
                key == "local" and line.length < (0.00065 if core else 0.00135)
            )
            if minor and line.length < 0.00010:
                continue
            if minor:
                tolerance = 0.000025 if core else 0.00004
            else:
                tolerance = 0.00006 if core else 0.00012
            simple = geo.set_precision(line.simplify(tolerance), 0.00001)
            if not simple.is_empty:
                target = extra if minor else base[key]
                target.append(coords(simple, 5))
    return base, extra


def areas(shapes, minimum, *, green=False):
    result = []
    for polygon in parts(geo.union_all(shapes), geo.Polygon):
        if polygon.area < minimum:
            continue
        tolerance = 0.00009 if CORE.intersects(polygon) else 0.0002
        # Large woodland boundaries dominate the overview. Generalise green
        # areas over ~27 ha while retaining finer outlines for small parks.
        if green and polygon.area > 0.000025:
            tolerance = 0.00035
        simple = geo.set_precision(polygon.simplify(tolerance), 0.0001)
        for piece in parts(simple, geo.Polygon):
            result.append(coords(piece.exterior))
    return result


# Source names in display priority order.
NAMES = {
    "city": ["Kathmandu", "Lalitpur", "Bhaktapur"],
    "airport": ["Tribhuvan International Airport"],
    "district": [
        "Kirtipur", "Budhanilkantha", "Madhyapur Thimi", "Kalanki", "Baudha",
        "Thankot", "Shankharapur", "Nasikasthan Sanga", "Godawari", "Banepa", "Dhulikhel",
        "Koteshwar", "Thamel", "Balaju", "Baneshwar", "Chandragiri", "Tokha",
        "Nagarjun", "Tarakeshwar", "Gokarneshwar", "Changunarayan", "Lubhu",
        "Suryabinayak", "Satdobato", "Gongabu", "Chabahil", "Mulpani",
        "Pharping", "Chapagaon", "Paunauti", "Kageshwori Manohara",
    ],
    "landmark": [
        "Pashupatinath Temple", "Swayambhunath", "Boudhanāth Stupa",
        "Basantapur Durbar Square", "Patan Durbar Square", "Bhaktapur Durbar Square",
        "Tribhuvan University", "Changu Narayan Temple", "Budhanilkantha Temple",
        "Patan Hospital", "Bir Hospital", "TU Teaching Hospital",
        "Dharahara", "Ratna Park", "Dashrath Rangasala Stadium", "Central Zoo",
        "Narayanhiti Palace Museum", "Garden of Dreams", "Rani Pokhari",
        "Nyatapola Temple", "TU Cricket Stadium", "Mulpani Cricket Stadium",
        "Shivapuri Peak", "Chandragiri Hill", "Phulchoki", "Gokarna Mahadev Temple",
        "Bajrayogini temple", "Kailashnath Mahadev Temple - The Tallest Statue of Shiva",
        "Entry national botanical garden", "Dakshinkali Temple",
        "Kathmandu University", "Dhulikhel Hospital",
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
        "Naya Baneshwar", "Maitighar", "Singha Durbar", "Maitidevi", "Dillibazar",
        "Sundhara", "Indra Chowk", "New Road Gate", "Asan Tol", "Bhotahity",
        "Bhaisepati", "Jhamsikhel", "Sanepa", "Pulchowk", "Kupondole", "Bagdol",
        "Ekantakuna", "Nakhipot", "Khumaltar", "Dhobighat", "Mangal Bazar",
        "Chhetrapati", "Sorakhutte", "Lainchaur Chowk", "Dallu", "Nayabazar",
        "Gairidhara", "Naxal", "Hattisar", "Bishalnagar", "Hadigaun", "Tangal",
        "Shankhamul Chok", "Battisputali", "Tilganga", "Minbhawan", "Jadibuti",
        "Chuchepati", "Mitrapark", "Machhapokhari", "Panipokhari", "Bhatbhateni",
        "Lokanthali", "Gatthaghar", "Nagdesh", "Sirutar", "Kamal Binayak",
        "Sudal", "Bageshwari", "Libali", "Suntol", "Lapsiphedi", "Bhotechaur",
        "Thali", "Nayapati", "Nanglebhare", "Hattigauda Chowk", "Tokha Chandeshwari",
        "Dharmasthali", "Mudkhu", "Okharpauwa", "Chauthe", "Chhatre Dyaurali",
        "Ramkot", "Baad Bhanjyang", "Matatirtha", "Chitlang", "Phakhel",
        "Chalnakhel", "Dukuchhap", "Devichaur", "Chhampi", "Thecho", "Lele",
        "Nallu", "Badikhel", "Bhardeu", "Godamchaur", "Bisankhunarayan",
        "Jharuwarasi", "Ranikot Gadhi", "Mahendra Jyoti", "Kalati Bhumidanda",
        "Budol", "Godam Chok", "Khadpu", "Chaukot", "Dhalmale", "Thadobato",
    ],
}

DISPLAY = {
    "Baudha": "Boudha", "Shankharapur": "Sankhu", "Nasikasthan Sanga": "Sanga",
    "Paunauti": "Panauti", "Boudhanāth Stupa": "Boudhanath Stupa",
    "Basantapur Durbar Square": "Kathmandu Durbar Square",
    "Dashrath Rangasala Stadium": "Dasharath Stadium",
    "Bajrayogini temple": "Bajrayogini Temple",
    "Kailashnath Mahadev Temple - The Tallest Statue of Shiva": "Kailashnath Mahadev",
    "Entry national botanical garden": "National Botanical Garden Entrance",
}
POINT_LANDMARKS = {"Patan Durbar Square", "Shivapuri Peak", "Chandragiri Hill",
                   "Phulchoki", "Gokarna Mahadev Temple", "Entry national botanical garden",
                   "Dakshinkali Temple"}


def labels(items):
    locations = {}
    campus_area = 0
    for tags, shape in items:
        name = tags.get("name:en", tags.get("name"))
        if name in ("Mulpani", "Kalimati", "Godawari") and tags.get("place") != "suburb":
            continue  # Prefer the suburb to smaller, identically named places.
        if name == "Chandragiri" and tags.get("place") != "town":
            continue
        if name == "Budhanilkantha" and tags.get("amenity") == "place_of_worship":
            name = "Budhanilkantha Temple"
        if name == "Dakshinkali Temple" and shape.centroid.y > 27.61:
            continue
        if name == "Kathmandu University":
            # Use the main campus, not the smaller parcels with the same name.
            if shape.area <= campus_area:
                continue
            campus_area = shape.area
        if shape.geom_type == "Point" and (tags.get("place") or name in POINT_LANDMARKS):
            locations.setdefault(name, shape)
        elif shape.area and name not in POINT_LANDMARKS and (
            name in NAMES["airport"] or name in NAMES["landmark"]
        ):
            locations[name] = shape.centroid
    result = []
    for kind, names in NAMES.items():
        for name in names:
            p = locations[name]
            result.append({"name": DISPLAY.get(name, name),
                           "lon": round(p.x, 5), "lat": round(p.y, 5), "kind": kind})
    return result


STREET_NAMES = {
    "kathmandu ringroad": "Ring Road", "kanti path": "Kantipath",
    "darbar marg": "Durbar Marg", "arniko raj marga": "Araniko Highway",
    "bagmati coridor yela marga": "Bagmati Corridor Yela Marga",
    "puspalal marg": "Pushpalal Marg", "tu road": "TU Road",
    "ku road": "KU Road", "bp highway": "BP Highway", "araniko rajmarg": "Araniko Highway",
}
PRIORITY = ["Ring Road", "Araniko Highway", "Durbar Marg", "Kantipath",
            "Tribhuvan Rajpath", "New Road", "Putali Sadak", "Bagmati Corridor"]


def street_name(tags):
    name = " ".join(tags.get("name:en", tags.get("name", "")).split())
    name = STREET_NAMES.get(name.lower(), name)
    if name in PRIORITY or name in ("TU Road", "KU Road", "BP Highway"):
        return name
    if not re.fullmatch(r"[A-Za-z][A-Za-z .'&-]{3,32}", name):
        return None
    if name.lower().startswith(("way ", "to ", "road to ", "unnamed ", "new road to ")):
        return None
    if re.search(r" (road|marg|marga|path|sadak|highway|rajpath|rajmarg|lokhpath|corridor|lane|galli)$",
                 name, re.I):
        return re.sub(r"\s*-\s*", "-", name.title()).replace("Kmc ", "KMC ")


def street_labels(groups, detailed):
    # For each name, prefer long, straight spans, then allow repeats far apart.
    # Scale longitudinal distances for a north-up Mercator screen at 27.7° N.
    result = []
    for name in sorted(groups, key=lambda n: PRIORITY.index(n) if n in PRIORITY else len(PRIORITY)):
        span = max(0.00065 if detailed else 0.0013, len(name) * (0.00005 if detailed else 0.0001))
        candidates = []
        for line in merged_lines(groups[name]):
            if line.length < span:
                continue
            count = int((line.length - span) / span * 2) + 1
            for i in range(count):
                d = span / 2 if count > 1 else line.length / 2
                d += (line.length - span) * i / max(count - 1, 1)
                a, b = line.interpolate(d - span / 2), line.interpolate(d + span / 2)
                score = a.distance(b) / span
                if score < 0.975:
                    continue
                angle = degrees(atan2(a.y - b.y, (b.x - a.x) * 0.885))
                p = line.interpolate(d)
                # Prefer the Narayanhiti approach and Jamal over outlying
                # same-name segments. Anchors remain on the original ways.
                if name == "Durbar Marg":
                    score -= abs(p.y - 27.7115) * 10
                elif name == "Kantipath":
                    score -= abs(p.y - 27.709) * 10
                candidates.append((score, p.x, p.y, (angle + 90) % 180 - 90))
        placed = []
        for _, x, y, angle in sorted(candidates, reverse=True):
            if any(hypot((x - u) * 0.885, y - v) < (0.007 if detailed else 0.017)
                   for u, v in placed):
                continue
            placed.append((x, y))
            result.append({"kind": "road", "name": name, "lon": round(x, 5),
                           "lat": round(y, 5), "angle": round(angle, 1)})
    return result


def build(items):
    roads = {key: [] for key in ROAD_TAGS}
    detail = []
    main_names, detail_names = defaultdict(list), defaultdict(list)
    polygons = {key: [] for key in AREA_TAGS}
    rivers, streams = [], []
    for tags, shape in items:
        if shape.geom_type in ("LineString", "MultiLineString", "GeometryCollection"):
            highway = tags.get("highway", "").removesuffix("_link")
            if highway and tags.get("area") != "yes":
                key = next((k for k, values in ROAD_TAGS.items() if highway in values), None)
                if key or highway in DETAIL:
                    paths = list(parts(shape, geo.LineString))
                    if key:
                        roads[key].extend(paths)
                    elif tags.get("access") != "private" and tags.get("service") != "parking_aisle":
                        detail.extend(paths)
                    else:
                        continue
                    name = street_name(tags)
                    if name and not tags["highway"].endswith("_link"):
                        group = main_names if key in ("major", "primary", "secondary") else detail_names
                        group[name].extend(paths)
            if tags.get("waterway") in ("river", "stream"):
                target = rivers if tags["waterway"] == "river" else streams
                target.extend(parts(shape, geo.LineString))
        for key, values in AREA_TAGS.items():
            if any(tags.get(k) == v for k, v in values):
                polygons[key].extend(parts(shape, geo.Polygon))

    base, extra = road_layers(roads, detail)
    return {
        "bounds": BOUNDS,
        "roads": base,
        "rivers": lines(rivers, 0, 0.00008) + lines(streams, 0.006, 0.00012),
        "water": areas(polygons["water"], 0.00000015),
        "parks": areas(polygons["parks"], 0.0000005, green=True),
        "airport": areas(polygons["airport"], 0),
        "labels": labels(items) + street_labels(main_names, False),
    }, {
        "roads": extra,
        "labels": street_labels(detail_names, True),
    }


if __name__ == "__main__":
    if len(sys.argv) != 2 or not __debug__:
        raise SystemExit("Usage: uv run tools/geography/build.py nepal-260101.osm.pbf")
    source = Path(sys.argv[1])
    with source.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != SNAPSHOT["sha256"]:
            raise SystemExit("Expected the 2026-01-01 Geofabrik Nepal extract")
    data = build(list(features(source)))
    base, detail = [(json.dumps(d, separators=(",", ":")) + "\n").encode() for d in data]
    # Validate both layers before replacing the last good pair.
    subprocess.run(["bun", Path(__file__).with_name("check.ts"), "--layers"],
                   input=base + detail, check=True)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "valley.json").write_bytes(base)
    (OUTPUT / "streets.json").write_bytes(detail)
