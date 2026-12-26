import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Point } from "@aayo/transit";
import type { Plugin } from "vite";
import { encode, type Streets, type Valley, valleyPaths } from "./src/map/coordinates.ts";
import { splitRoads } from "./src/map/tiles.ts";

function asset(name: string, data: unknown) {
  const source = JSON.stringify(data);
  const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
  return { fileName: `assets/${name}-${hash}.json`, source };
}

/** The two indexes carry labels and the bounds of the road tiles they reference. */
export function mapFiles(base: Valley<Point[]>, detail: Streets<Point[]>) {
  const files = new Map<string, string>();
  function add(name: string, data: unknown) {
    const file = asset(name, data);
    files.set(file.fileName, file.source);
    return `/${file.fileName}`;
  }
  const tiles = (name: string, roads: Point[][]) =>
    splitRoads(roads).map(({ paths, ...bounds }) => ({ ...bounds, url: add(name, encode(paths)) }));
  const overview = { ...base, roads: { ...base.roads, local: [] } };
  const valley = add("valley", {
    ...valleyPaths(overview, encode),
    tiles: tiles("local", base.roads.local),
  });
  const streets = add("streets", { labels: detail.labels, tiles: tiles("detail", detail.roads) });
  return { files, valley, streets };
}

/** Keep the public WGS84 downloads intact. Phones load smaller, cacheable layers. */
export function mapAssets(): Plugin {
  const read = (name: string) =>
    JSON.parse(readFileSync(new URL(`./public/${name}.json`, import.meta.url), "utf8"));
  const base: Valley<Point[]> = read("valley");
  const detail: Streets<Point[]> = read("streets");
  const { files, valley, streets } = mapFiles(base, detail);
  const graph = JSON.parse(readFileSync(new URL("./walking.json", import.meta.url), "utf8"));
  const walking: Record<string, string> = {};
  for (const [key, tile] of Object.entries(graph)) {
    const { fileName, source } = asset("walk", tile);
    files.set(fileName, source);
    walking[key] = `/${fileName}`;
  }
  // The reusable index points to the same graph served to riders, including
  // when the build is hosted in a subdirectory. Never ship a second graph.
  files.set(
    "walking.json",
    JSON.stringify({
      attribution: "© OpenStreetMap contributors",
      license: "https://opendatacommons.org/licenses/odbl/1-0/",
      source: "Geofabrik Nepal 2026-01-01",
      encoding:
        "Each line has a node count, followed by (id, longitude E5, latitude E5) deltas. Reset the three counters to zero per tile. Join on node ID.",
      tiles: Object.fromEntries(Object.entries(walking).map(([key, url]) => [key, url.slice(1)])),
    }),
  );
  return {
    name: "aayo-map-assets",
    config: () => ({
      define: {
        __AAYO_MAPS__: JSON.stringify({ valley, streets }),
        __AAYO_WALKS__: JSON.stringify(walking),
      },
    }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const source = files.get(req.url?.slice(1) ?? "");
        if (!source) return next();
        res.setHeader("Content-Type", "application/json");
        res.end(source);
      });
    },
    generateBundle() {
      for (const [fileName, source] of files) this.emitFile({ type: "asset", fileName, source });
    },
  };
}
