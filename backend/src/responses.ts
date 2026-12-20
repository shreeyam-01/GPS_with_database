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
  for (const file of readdirSync(join(root, "assets"), { withFileTypes: true })) {
    if (!file.isFile()) continue;
    const map = /^(valley|streets)-[a-f0-9]{16}\.json$/.exec(file.name);
    if (map) required.delete(map[1]);
    if (map || /\.(js|css|woff2)$/.test(file.name)) paths.push(`assets/${file.name}`);
  }
  if (required.size) throw new Error("Missing compiled map layers");
  await Promise.all(
    paths.map(async (path) => {
      const file = Bun.file(join(root, path));
      const cache = path.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache";
      web.set(`/${path}`, resource(await file.bytes(), file.type, cache));
    }),
  );
  app.get("*", (c) => {
    const path = c.req.path;
    const page = [
      "/",
      "/plan",
      "/saved",
      "/admin",
      "/routes",
      "/login",
      "/account",
      "/tracker",
    ].includes(path)
      ? "/index.html"
      : path;
    const respond = web.get(page);
    return respond ? respond(c) : c.notFound();
  });
}
