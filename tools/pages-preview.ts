import assert from "node:assert/strict";
import { join } from "node:path";

const port = Number(process.env.AAYO_PAGES_TEST_PORT ?? 0);
assert(Number.isInteger(port) && port >= 0 && port < 65536);
const root = join(import.meta.dir, "../dist/pages/aayo");
const files = new Map<string, Bun.BunFile>();
for await (const name of new Bun.Glob("**/*").scan({ cwd: root, onlyFiles: true })) {
  files.set(`/aayo/${name.replaceAll("\\", "/")}`, Bun.file(join(root, name)));
}
const index = files.get("/aayo/index.html");
assert(index, "Run bun run build:pages first.");
files.set("/aayo/", index);

// Serve only build output, with the same subpath and missing-page behavior as Pages.
const server = Bun.serve({
  hostname: "127.0.0.1",
  port,
  development: false,
  fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response(null, { status: 405 });
    const file = files.get(new URL(request.url).pathname);
    return file ? new Response(file) : new Response(null, { status: 404 });
  },
});
console.log(`Pages listening on ${server.port}`);
