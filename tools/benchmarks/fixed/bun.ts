// Benchmark only. Both handlers serve the same synthetic delta on loopback.
import { readFileSync } from "node:fs";

const frame = JSON.parse(readFileSync("frame.json", "utf8"));
const base = frame.request["Aayo-Base"];
const headers = new Headers(frame.headers);
const body = Buffer.from(frame.body, "base64");
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 15,
  maxRequestBodySize: 8192,
  fetch(req) {
    if (
      req.method !== "GET" ||
      new URL(req.url).pathname !== "/api/live" ||
      req.headers.get("Aayo-Base") !== base ||
      req.headers.get("Accept-Encoding") !== "gzip, deflate, br, zstd"
    )
      return new Response(null, { status: 404 });
    return new Response(body, { headers });
  },
});
console.log(server.port);
