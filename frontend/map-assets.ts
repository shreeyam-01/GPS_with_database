import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Point } from "@aayo/transit";
import type { Plugin } from "vite";
import { encode, type Streets, type Valley, valleyPaths } from "./src/map/coordinates.ts";

function asset(name: string, data: unknown) {
  const source = JSON.stringify(data);
  const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
  return { fileName: `assets/${name}-${hash}.json`, source };
}

/** Keep the public WGS84 downloads intact. Phones load smaller, cacheable layers. */
export function mapAssets(): Plugin {
  const read = (name: string) =>
    JSON.parse(readFileSync(new URL(`./public/${name}.json`, import.meta.url), "utf8"));
  const base: Valley<Point[]> = read("valley");
  const detail: Streets<Point[]> = read("streets");
  const valley = asset("valley", valleyPaths(base, encode));
  const streets = asset("streets", { ...detail, roads: encode(detail.roads) });
  const files = [valley, streets];
  return {
    name: "aayo-map-assets",
    config: () => ({
      define: {
        __AAYO_MAPS__: JSON.stringify({
          valley: `/${valley.fileName}`,
          streets: `/${streets.fileName}`,
        }),
      },
    }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files.find((f) => req.url === `/${f.fileName}`);
        if (!file) return next();
        res.setHeader("Content-Type", "application/json");
        res.end(file.source);
      });
    },
    generateBundle() {
      for (const file of files) this.emitFile({ type: "asset", ...file });
    },
  };
}
