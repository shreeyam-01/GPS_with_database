import { readdirSync } from "node:fs";
import { join } from "node:path";
import { brotliCompress, brotliCompressSync, constants } from "node:zlib";
import type { Context, Hono } from "hono";

function compress(bytes: Uint8Array, quality: number) {
  return brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } });
}

// For a popular live frame, spend spare CPU on a smaller encoding without
// making the first readers or the GPS writer wait. No job queue: a busy
// compressor, an oversized fleet or a failed attempt leaves quality 5 in place.
let compressing = 0;
function compact(bytes: Uint8Array, save: (result: Buffer<ArrayBuffer>) => void) {
  if (compressing >= 2 || bytes.length > 256 * 1024) return;
  compressing++;
  brotliCompress(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }, (err, result) => {
    compressing--;
    if (!err) save(result);
  });
}

/** Share each encoding across readers. Only the largest first-screen assets
 * pay for high-quality compression at startup. Keep the hot GPS path cheap. */
export function resource(
  bytes: Uint8Array<ArrayBuffer>,
  type: string,
  cache = "no-cache",
  strategy: "preload" | "popular" | "lazy" = "lazy",
) {
  const etag = `W/"${Bun.hash(bytes).toString(16)}"`;
  const compressible = bytes.length > 1024 && !type.startsWith("font/");
  let br = compressible && strategy === "preload" ? compress(bytes, 11) : undefined;
  let reads = 0;
  let gzip: Uint8Array<ArrayBuffer> | undefined;
  return (c: Context) => {
    c.header("Cache-Control", cache);
    c.header("ETag", etag);
    c.header("Vary", "Accept-Encoding", { append: true });
    if (c.req.header("If-None-Match") === etag) return c.body(null, 304);
    c.header("Content-Type", type);
    if (compressible) {
      const encoding = preferredEncoding(c.req.header("Accept-Encoding"));
      if (encoding) {
        c.header("Content-Encoding", encoding);
        if (encoding === "br") {
          br ??= compress(bytes, 5);
          // The callback owns only this representation. A newer snapshot
          // gets its own closure, even while a previous job is in flight.
          if (strategy === "popular" && ++reads === 8) {
            compact(bytes, (smaller) => {
              if (br && smaller.length < br.length) br = smaller;
            });
          }
          return c.body(br);
        }
        gzip ??= Bun.gzipSync(bytes, { level: 4 });
        return c.body(gzip);
      }
    }
    return c.body(bytes);
  };
}

function preferredEncoding(value = "") {
  if (value === "gzip") return "gzip";
  let br = 0;
  let gzip = 0;
  for (const entry of value.toLowerCase().split(",")) {
    const [name, quality] = entry.trim().split(/\s*;\s*q\s*=\s*/);
    const weight = quality === undefined ? 1 : Number(quality);
    if (!(weight > 0 && weight <= 1)) continue;
    if (name === "br") br = weight;
    if (name === "gzip") gzip = weight;
  }
  if (br > 0 && br >= gzip) return "br";
  if (gzip > 0) return "gzip";
}

export function jsonResource(data: unknown, cache?: string, strategy?: "popular") {
  return resource(
    new TextEncoder().encode(JSON.stringify(data)),
    "application/json; charset=utf-8",
    cache,
    strategy,
  );
}

/** Serve only known files from the Vite build. No user input becomes a filesystem path. */
export async function mountWeb(app: Hono, root: string) {
  const web = new Map<string, ReturnType<typeof resource>>();
  const paths = [
    "index.html",
    "aayo.svg",
    "valley-ride.svg",
    "valley.json",
    "streets.json",
    "licenses.txt",
  ];
  const required = new Set(["valley", "streets"]);
  if (await Bun.file(join(root, "walking.json")).exists()) paths.push("walking.json");
  // Older web builds have neither file. Both must be revalidated on deployment.
  if (await Bun.file(join(root, "offline.json")).exists())
    paths.push("offline.json", "offline-worker.js");
  const maps = new Map<string, string>();
  const tiles = new Set<string>();
  for (const file of readdirSync(join(root, "assets"), { withFileTypes: true })) {
    if (!file.isFile()) continue;
    const map = /^(valley|streets|local|detail|walk)-([a-f0-9]{16})\.json$/.exec(file.name);
    if (map) {
      required.delete(map[1]);
      maps.set(`assets/${file.name}`, map[2]);
    }
    if (map || /\.(js|css|woff2)$/.test(file.name)) paths.push(`assets/${file.name}`);
  }
  if (required.size) throw new Error("Missing compiled map layers");
  await Promise.all(
    paths.map(async (path) => {
      const file = Bun.file(join(root, path));
      const bytes = await file.bytes();
      const hash = maps.get(path);
      if (hash && !Bun.SHA256.hash(bytes, "hex").startsWith(hash))
        throw new Error(`Incorrect compiled map content: ${path}`);
      if (/^assets\/(valley|streets)-/.test(path) && hash) {
        const index = JSON.parse(new TextDecoder().decode(bytes)) as { tiles: { url: string }[] };
        for (const tile of index.tiles) tiles.add(tile.url);
      }
      if (path === "walking.json") {
        const index = JSON.parse(new TextDecoder().decode(bytes)) as {
          tiles: Record<string, string>;
        };
        for (const file of Object.values(index.tiles)) tiles.add(`/${file}`);
      }
      const cache = path.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache";
      const preload = /^assets\/(app|valley)-/.test(path);
      web.set(`/${path}`, resource(bytes, file.type, cache, preload ? "preload" : "lazy"));
    }),
  );
  for (const url of tiles) if (!web.has(url)) throw new Error(`Missing compiled road tile: ${url}`);
  const pages = new Set([
    "/",
    "/plan",
    "/offline",
    "/contribute",
    "/contributions",
    "/fares",
    "/saved",
    "/admin",
    "/routes",
    "/login",
    "/account",
    "/tracker",
    "/inbox",
    "/suggest",
  ]);
  app.get("*", (c) => {
    const path = c.req.path;
    // Let the router canonicalize shared links without a second request.
    // Files and API endpoints still require the exact path.
    const page = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
    const respond = web.get(pages.has(page) ? "/index.html" : path);
    return respond ? respond(c) : c.notFound();
  });
}
