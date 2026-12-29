import assert from "node:assert/strict";
import { join } from "node:path";
import type { Label, Streets, Valley } from "../../frontend/src/map/coordinates";
import type { Point } from "../../packages/transit/src/types";
import snapshot from "./snapshot.json";

const [west, south, east, north] = snapshot.bounds;
const frontend = join(import.meta.dir, "../../frontend");
const gzip = (bytes: Uint8Array<ArrayBuffer>) => Bun.gzipSync(bytes, { level: 9 }).length;
const parse = <T>(bytes: Uint8Array) =>
  JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(bytes)) as T;

function point(p: Point) {
  assert(Array.isArray(p) && p.length === 2);
  const [x, y] = p;
  assert(
    Number.isFinite(x) && Number.isFinite(y) && west <= x && x <= east && south <= y && y <= north,
    "Point outside map",
  );
}

// Decode independently of the browser and check shared nodes across tile boundaries.
export function walks(tiles: Record<string, number[]>) {
  assert(tiles && typeof tiles === "object" && !Array.isArray(tiles) && Object.keys(tiles).length);
  const nodes = new Map<number, Point>();
  let edges = 0;
  for (const [key, tile] of Object.entries(tiles)) {
    assert(Array.isArray(tile) && tile.length && tile.every(Number.isSafeInteger), key);
    let i = 0,
      node = 0,
      x = 0,
      y = 0;
    while (i < tile.length) {
      const n = tile[i++];
      assert(n >= 2 && i + 3 * n <= tile.length, `Truncated walk: ${key}`);
      for (let j = 0; j < n; j++) {
        const previous = node,
          a = x,
          b = y;
        node += tile[i++];
        x += tile[i++];
        y += tile[i++];
        point([x / 100000, y / 100000]);
        assert(node >= 0 && Number.isSafeInteger(node), key);
        const prior = nodes.get(node);
        if (prior) assert(prior[0] === x && prior[1] === y, `Conflicting walking node ${node}`);
        else nodes.set(node, [x, y]);
        if (j) {
          assert(previous !== node, "Self-loop in walking graph");
          assert.equal(
            key,
            `${Math.floor((x + a) / 8000)},${Math.floor((y + b) / 8000)}`,
            "Misplaced walking edge",
          );
          edges++;
        }
      }
    }
  }
  return { tiles: Object.keys(tiles).length, nodes: nodes.size, edges };
}

function keys(object: object, expected: string[]) {
  assert.deepEqual(Object.keys(object).sort(), expected.sort());
}

export function paths(name: string, lines: Point[][]) {
  assert(Array.isArray(lines) && lines.length, name);
  const ring = ["water", "parks", "airport"].includes(name);
  let points = 0;
  for (const path of lines) {
    assert(Array.isArray(path) && path.length >= 2, name);
    let area = 0;
    for (let i = 0; i < path.length; i++) {
      point(path[i]);
      if (!i) continue;
      const [x, y] = path[i - 1],
        [u, v] = path[i];
      assert(x !== u || y !== v, `Duplicate vertex: ${name}`);
      area += x * v - y * u;
    }
    if (ring) {
      assert(path.length >= 4 && Math.abs(area) > 1e-10, `Degenerate polygon: ${name}`);
      assert.deepEqual(path[0], path.at(-1), `Open polygon: ${name}`);
    }
    points += path.length;
  }
  return points;
}

const expected: Record<string, Point> = {
  Thankot: [85.216, 27.69],
  Sankhu: [85.466, 27.731],
  Sanga: [85.482, 27.64],
  Godawari: [85.374, 27.598],
  Banepa: [85.524, 27.63],
  Panauti: [85.516, 27.585],
  Dhulikhel: [85.553, 27.619],
  Khadpu: [85.53, 27.614],
  "Kathmandu University": [85.538, 27.619],
  "Dhulikhel Hospital": [85.548, 27.617],
  "Banepa Panauti Khopasi Road": [85.519, 27.594],
  "Araniko Highway": [85.55, 27.624],
  "BP Highway": [85.551, 27.62],
  "Pashupatinath Temple": [85.349, 27.71],
  "Boudhanath Stupa": [85.362, 27.721],
  "Durbar Marg": [85.318, 27.712],
  Kantipath: [85.315, 27.709],
};

function labels({ labels, roads }: Valley<Point[]>, detail: Label[]) {
  assert(Array.isArray(labels) && Array.isArray(detail));
  const places = labels.filter((p) => p.kind !== "road").map((p) => p.name);
  assert.equal(new Set(places).size, places.length);
  assert.deepEqual(
    new Set(labels.map((p) => p.kind)),
    new Set(["city", "district", "place", "airport", "landmark", "road"]),
  );
  assert.deepEqual(new Set(detail.map((p) => p.kind)), new Set(["road"]));
  for (const label of [...labels, ...detail]) {
    const fields = ["name", "kind", "lon", "lat"];
    if (label.kind === "road") {
      fields.push("angle");
      assert(typeof label.angle === "number" && Math.abs(label.angle) <= 90);
    }
    keys(label, fields);
    assert(typeof label.name === "string" && /^[ -~]+$/.test(label.name) && label.name.trim());
    point([label.lon, label.lat]);
  }
  for (const name of [
    "Kathmandu",
    "Lalitpur",
    "Bhaktapur",
    "Kalanki",
    "Kirtipur",
    "Boudha",
    "Budhanilkantha",
    "Thankot",
    "Chandragiri",
    "Tokha",
    "Sankhu",
    "Gokarneshwar",
    "Sanga",
    "Godawari",
    "Patan Hospital",
    "Tribhuvan University",
    "Tribhuvan International Airport",
    "Boudhanath Stupa",
  ]) {
    assert(places.includes(name), name);
  }
  for (const name of ["Ring Road", "Araniko Highway", "Durbar Marg", "Kantipath"]) {
    assert(
      labels.some((p) => p.kind === "road" && p.name === name),
      name,
    );
  }
  for (const [name, [lon, lat]] of Object.entries(expected)) {
    const near = (x: number, y: number, d: number) =>
      Math.abs(x - lon) < d && Math.abs(y - lat) < d;
    assert(
      labels.some((p) => p.name === name && near(p.lon, p.lat, 0.003)),
      name,
    );
    assert(
      Object.values(roads).some((group) =>
        group.some((path) => path.some(([x, y]) => near(x, y, 0.004))),
      ),
      `Missing road near ${name}`,
    );
  }
}

function layers(base: Uint8Array<ArrayBuffer>, detail: Uint8Array<ArrayBuffer>) {
  const data = parse<Valley<Point[]>>(base),
    streets = parse<Streets<Point[]>>(detail);
  keys(data, ["bounds", "roads", "rivers", "water", "parks", "airport", "labels"]);
  assert.deepEqual(data.bounds, snapshot.bounds);
  keys(data.roads, ["major", "primary", "secondary", "local"]);
  keys(streets, ["roads", "labels"]);
  const { roads, rivers, airport, parks, water } = data;
  for (const [key, lines] of Object.entries({
    ...roads,
    rivers,
    detail: streets.roads,
    airport,
    parks,
    water,
  })) {
    const points = paths(key, lines);
    console.log(`${key}: ${lines.length} paths, ${points} points`);
  }
  labels(data, streets.labels);
  assert(base.length <= 3_500_000);
  for (const [bytes, layer, limit] of [
    [base, data, 650_000],
    [detail, streets, 1_000_000],
  ] as const) {
    const compressed = gzip(bytes);
    console.log(`${layer.labels.length} labels; ${bytes.length} bytes, ${compressed} gzip`);
    assert(compressed <= limit, "Map transfer budget exceeded");
  }
}

if (import.meta.main) {
  if (Bun.argv.length === 3 && Bun.argv[2] === "--layers") {
    const bytes = await Bun.stdin.bytes();
    const split = bytes.indexOf(10) + 1;
    assert(split > 0 && split < bytes.length, "Expected two JSON lines");
    layers(bytes.subarray(0, split), bytes.subarray(split));
  } else {
    assert.equal(Bun.argv.length, 2);
    const read = (file: string) => Bun.file(join(frontend, file)).bytes();
    layers(await read("public/valley.json"), await read("public/streets.json"));
    const raw = await read("walking.json");
    const { tiles, nodes, edges } = walks(parse(raw));
    const compressed = gzip(raw);
    console.log(
      `Walks: ${tiles} tiles, ${nodes} nodes, ${edges} edges; ${raw.length} bytes, ${compressed} gzip`,
    );
    assert(nodes > 500_000 && raw.length <= 6_000_000 && compressed <= 2_000_000);
  }
}
