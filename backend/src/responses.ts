import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Context, Hono } from "hono";

/** Compress once per immutable resource or snapshot, never once per rider. */
export function resource(bytes: Uint8Array<ArrayBuffer>, type: string, cache = "no-cache") {
  const etag = `W/"${Bun.hash(bytes).toString(16)}"`;
  const gzip =
    bytes.length > 1024 && !type.startsWith("font/") ? Bun.gzipSync(bytes, { level: 4 }) : null;
  return (c: Context) => {
    c.header("Cache-Control", cache);
    c.header("ETag", etag);
    c.header("Vary", "Accept-Encoding");
    if (c.req.header("If-None-Match") === etag) return c.body(null, 304);
    c.header("Content-Type", type);
    if (gzip && acceptsGzip(c.req.header("Accept-Encoding"))) {
      c.header("Content-Encoding", "gzip");
      return c.body(gzip);
    }
    return c.body(bytes);
  };
}

function acceptsGzip(value = "") {
  return value.split(",").some((entry) => {
    const [name, quality] = entry
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q=/);
    return name === "gzip" && (quality === undefined || Number(quality) > 0);
  });
}

export function jsonResource(data: unknown, cache?: string) {
  return resource(
    new TextEncoder().encode(JSON.stringify(data)),
    "application/json; charset=utf-8",
    cache,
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
  // Older web builds have neither file. Both must be revalidated on deployment.
  if (await Bun.file(join(root, "offline.json")).exists())
    paths.push("offline.json", "offline-worker.js");
  const maps = new Map<string, string>();
  const tiles = new Set<string>();
  for (const file of readdirSync(join(root, "assets"), { withFileTypes: true })) {
    if (!file.isFile()) continue;
    const map = /^(valley|streets|local|detail)-([a-f0-9]{16})\.json$/.exec(file.name);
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
        const index = JSON.parse(new TextDecoder().decode(bytes));
        for (const tile of index.tiles) tiles.add(tile.url);
      }
      const cache = path.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache";
      web.set(`/${path}`, resource(bytes, file.type, cache));
    }),
  );
  for (const url of tiles) if (!web.has(url)) throw new Error(`Missing compiled road tile: ${url}`);
  app.get("*", (c) => {
    const path = c.req.path;
    const page = [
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
    ].includes(path)
      ? "/index.html"
      : path;
    const respond = web.get(page);
    return respond ? respond(c) : c.notFound();
  });
}
