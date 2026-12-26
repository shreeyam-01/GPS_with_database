# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium==4.2.0"]
# ///
"""Make small undirected pedestrian graph tiles from the pinned Nepal OSM extract.

© OpenStreetMap contributors, ODbL 1.0. See docs/geography.md.
"""
import hashlib
import json
from collections import defaultdict
from pathlib import Path
import sys

import osmium

from check import BOUNDS

SOURCE = "c90d8c81a7c0b57a7220799fddcd4b90f6c0597c13034b9f2eb5653353aa7bd0"
ROADS = set("residential living_street service unclassified pedestrian footway steps path tertiary secondary primary".split())
YES = {"yes", "designated", "permissive", "official"}
OUT = Path(__file__).resolve().parents[2] / "frontend/walking.json"


def allowed(tags):
    if "foot" in tags:
        return tags["foot"] in YES
    return "access" not in tags or tags["access"] in YES


def graph(source):
    with open(source, "rb") as handle:
        if hashlib.file_digest(handle, "sha256").hexdigest() != SOURCE:
            raise ValueError("Unexpected OSM snapshot")
    blocked = set()
    ids = {}
    tiles = defaultdict(list)
    west, south, east, north = BOUNDS
    # Preserve shared node identity, including across tile boundaries. A
    # geometric crossing (e.g. a bridge) does not establish connectivity.
    stream = osmium.FileProcessor(source, osmium.osm.NODE | osmium.osm.WAY).with_locations()
    for item in stream.with_filter(osmium.filter.KeyFilter("highway", "barrier", "access", "foot")):
        tags = item.tags
        if item.is_node():
            if not allowed(tags) or (tags.get("barrier") not in (None, "bollard", "kerb", "entrance") and
                                     tags.get("foot") not in YES):
                blocked.add(item.id)
            continue
        if not item.is_way() or not item.nodes or not item.nodes[0].location.valid():
            continue
        if not (85 < item.nodes[0].lon < 85.8 and 27.3 < item.nodes[0].lat < 28.1):
            continue
        road = tags.get("highway", "")
        if road not in ROADS or not allowed(tags) or tags.get("area") == "yes":
            continue
        if (tags.get("sidewalk") in ("no", "separate") or "foot:conditional" in tags
                or tags.get("oneway:foot") in ("yes", "-1") or "ford" in tags
                or tags.get("service") == "driveway"):
            continue
        last = None
        previous_tile = None
        for n in item.nodes:
            if (n.ref in blocked or not n.location.valid()
                    or not (west <= n.lon <= east and south <= n.lat <= north)):
                last = None
                previous_tile = None
                continue
            point = (ids.setdefault(n.ref, len(ids)), round(n.lon * 100000), round(n.lat * 100000))
            if last and last[0] != point[0]:
                key = ((last[1] + point[1]) // 8000, (last[2] + point[2]) // 8000)
                if key != previous_tile:
                    tiles[key].append([last])
                tiles[key][-1].append(point)
                previous_tile = key
            last = point
    data = {}
    for (x, y), lines in sorted(tiles.items()):
        # Flat, delta-coded node triples with a positive length per line.
        encoded = []
        i = u = v = 0
        for line in lines:
            encoded.append(len(line))
            for j, a, b in line:
                encoded.extend([j-i, a-u, b-v])
                i, u, v = j, a, b
        data[f"{x},{y}"] = encoded
    print(f"{len(tiles)} tiles, {len(ids)} nodes")
    OUT.write_text(json.dumps(data, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    graph(sys.argv[1])
