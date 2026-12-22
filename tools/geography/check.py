"""Offline, standard-library checks for the rider map asset."""

import gzip
import json
from pathlib import Path

PUBLIC = Path(__file__).resolve().parents[2] / "frontend/public"
BOUNDS = [85.17, 27.54, 85.57, 27.83]


def point(p):
    x, y = p
    assert all(type(n) in (int, float) for n in p), p
    west, south, east, north = BOUNDS
    assert west <= x <= east and south <= y <= north, p


def check(raw, detail):
    data = json.loads(raw)
    assert set(data) == {"bounds", "roads", "rivers", "water", "parks", "airport", "labels"}
    assert data["bounds"] == BOUNDS
    assert set(data["roads"]) == {"major", "primary", "secondary", "local"}
    layers = {**data["roads"], "rivers": data["rivers"]}
    streets = json.loads(detail)
    assert set(streets) == {"roads", "labels"}
    layers["detail"] = streets["roads"]
    rings = {"water", "parks", "airport"}
    layers.update({key: data[key] for key in sorted(rings)})
    for key, paths in layers.items():
        assert isinstance(paths, list) and paths, key
        print(f"{key}: {len(paths)} paths, {sum(map(len, paths))} points")
        for path in paths:
            assert len(path) >= 2
            for p in path:
                point(p)
            assert all(a != b for a, b in zip(path, path[1:])), path
            if key in rings:
                assert len(path) >= 4 and path[0] == path[-1], path
                assert abs(sum(x * v - y * u for (x, y), (u, v)
                               in zip(path, path[1:]))) > 1e-10, path

    labels = data["labels"]
    names = [label["name"] for label in labels if label["kind"] != "road"]
    assert len(set(names)) == len(names)
    assert {p["kind"] for p in labels} == {"city", "district", "place", "airport", "landmark", "road"}
    assert {p["kind"] for p in streets["labels"]} == {"road"}
    for label in labels + streets["labels"]:
        keys = {"name", "lon", "lat", "kind"}
        if label["kind"] == "road":
            keys.add("angle")
            assert type(label["angle"]) in (int, float) and -90 <= label["angle"] <= 90
        assert set(label) == keys
        assert label["name"].isascii() and label["name"].strip()
        point([label["lon"], label["lat"]])
    for name in ("Kathmandu", "Lalitpur", "Bhaktapur", "Kalanki", "Kirtipur", "Boudha",
                 "Budhanilkantha", "Thankot", "Chandragiri", "Tokha", "Sankhu", "Gokarneshwar",
                 "Sanga", "Godawari", "Patan Hospital", "Tribhuvan University",
                 "Tribhuvan International Airport", "Boudhanath Stupa"):
        assert name in names, name
    for name in ("Ring Road", "Araniko Highway", "Durbar Marg", "Kantipath"):
        assert any(p["name"] == name and p["kind"] == "road" for p in labels), name
    # Catch similarly named features in different towns and missing roads
    # around the new edges of the map.
    expected = {
        "Thankot": (85.216, 27.690), "Sankhu": (85.466, 27.731),
        "Sanga": (85.482, 27.640), "Godawari": (85.374, 27.598),
        "Banepa": (85.524, 27.630), "Panauti": (85.516, 27.585),
        "Dhulikhel": (85.553, 27.619), "Khadpu": (85.530, 27.614),
        "Kathmandu University": (85.538, 27.619), "Dhulikhel Hospital": (85.548, 27.617),
        "Banepa Panauti Khopasi Road": (85.519, 27.594),
        "Araniko Highway": (85.550, 27.624), "BP Highway": (85.551, 27.620),
        "Pashupatinath Temple": (85.349, 27.710), "Boudhanath Stupa": (85.362, 27.721),
        "Durbar Marg": (85.318, 27.712), "Kantipath": (85.315, 27.709),
    }
    for name, (lon, lat) in expected.items():
        assert any(p["name"] == name and abs(p["lon"] - lon) < 0.003
                   and abs(p["lat"] - lat) < 0.003 for p in labels), name
        assert any(abs(x - lon) < 0.004 and abs(y - lat) < 0.004
                   for group in data["roads"].values() for path in group for x, y in path), name
    for blob, layer in [(raw, data), (detail, streets)]:
        compressed = len(gzip.compress(blob, compresslevel=9, mtime=0))
        print(f"{len(layer['labels'])} labels; {len(blob)} bytes, {compressed} gzip")
        if layer is data:
            assert len(blob) <= 3_500_000 and compressed <= 650_000
        else:
            assert compressed <= 1_000_000


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable assertions")
    check((PUBLIC / "valley.json").read_bytes(), (PUBLIC / "streets.json").read_bytes())
