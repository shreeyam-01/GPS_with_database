"""Offline, standard-library checks for the rider map asset."""

import gzip
import json
from pathlib import Path

ASSET = Path(__file__).resolve().parents[2] / "frontend/public/valley.json"
BOUNDS = [85.23, 27.615, 85.46, 27.79]


def point(p):
    x, y = p
    assert all(type(n) in (int, float) for n in p), p
    west, south, east, north = BOUNDS
    assert west <= x <= east and south <= y <= north, p


def check(raw):
    data = json.loads(raw)
    assert set(data) == {"bounds", "roads", "rivers", "water", "parks", "airport", "labels"}
    assert data["bounds"] == BOUNDS
    assert set(data["roads"]) == {"major", "primary", "secondary", "local"}
    layers = {**data["roads"], "rivers": data["rivers"]}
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
    names = {label["name"] for label in labels}
    assert len(names) == len(labels)
    assert {p["kind"] for p in labels} == {"city", "district", "place", "airport", "landmark"}
    for label in labels:
        assert set(label) == {"name", "lon", "lat", "kind"}
        assert label["name"].isascii() and label["name"].strip()
        point([label["lon"], label["lat"]])
    for name in ("Kathmandu", "Lalitpur", "Bhaktapur", "Kalanki", "Kirtipur",
                 "Boudha", "Budhanilkantha", "Temple", "Hospital", "University", "Airport"):
        assert any(name in n for n in names), name
    compressed = len(gzip.compress(raw, compresslevel=9, mtime=0))
    print(f"{len(labels)} labels; {len(raw)} bytes, {compressed} gzip")
    assert len(raw) <= 1_800_000
    assert compressed <= 400_000


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable assertions")
    check(ASSET.read_bytes())
