import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Roster } from "@aayo/transit";
import { Hono } from "hono";
import { pilot, validateCatalogue } from "./catalogue";
import { roadService } from "./road-service";
import { website } from "./website";

// Publish only the public catalogue and labels. No endpoint, device credentials,
// accounts, saved trips or server database are required on the static host.
const output = "dist/pages/aayo/";
const origin = "https://shreyam1008.github.io/aayo";
const network = validateCatalogue(pilot, true);
const { registered } = roadService(network, 530);
const app = new Hono();
await website(app, network, origin);
const save = (path: string, data: string) => writeFileSync(output + path, data);
save(
  "network.json",
  JSON.stringify({
    routes: network.routes,
    stops: [...network.stops.values()],
    demo: true,
    source: network.source,
    version: network.version,
  }),
);
save(
  "services.json",
  JSON.stringify({
    networkVersion: network.version,
    vehicles: registered.map(({ vehicle, untracked }) => ({
      routeId: vehicle.routeId,
      name: vehicle.name,
      gps: !untracked,
    })),
  } satisfies Roster),
);
save(".nojekyll", "");
renameSync(`${output}index.html`, `${output}app.html`);
const shell = readFileSync(`${output}app.html`, "utf8")
  .replaceAll('href="/about"', 'href="/aayo/"')
  .replaceAll('href="/ne"', 'href="/aayo/ne.html"');
save("app.html", shell);
const manifest = JSON.parse(readFileSync(`${output}offline.json`, "utf8")) as {
  path: string;
  hash: string;
  bytes: number;
}[];
for (const file of manifest) {
  if (file.path === "/index.html") {
    file.path = "/app.html";
    file.bytes = Buffer.byteLength(shell);
    file.hash = createHash("sha256").update(shell).digest("hex");
  }
  file.path = `/aayo${file.path}`;
}
save("offline.json", JSON.stringify(manifest));
for (const path of ["/about", "/ne", "/sitemap.xml"]) {
  const html = (await (await app.request(path)).text())
    .replaceAll(`${origin}/about`, `${origin}/`)
    .replaceAll(`${origin}/ne`, `${origin}/ne.html`)
    .replaceAll('href="/about"', 'href="/aayo/"')
    .replaceAll('href="/ne"', 'href="/aayo/ne.html"')
    .replaceAll(/(src|href)="\/([\w-]+\.svg)"/g, '$1="/aayo/$2"')
    .replaceAll(
      /href="\/(plan|routes|fares|offline|contribute)?(\?[^"]*)?"/g,
      'href="/aayo/app.html#/$1$2"',
    )
    .replace(
      "Send a stop, route or frequency for review.",
      "Prepare a route or stop correction on this device.",
    )
    .replace(
      "समीक्षाका लागि बिसौनी, मार्ग वा समय पठाउनुहोस्।",
      "यही उपकरणमा बिसौनी वा मार्गको विवरण तयार गर्नुहोस्।",
    );
  save(path === "/about" ? "index.html" : path === "/ne" ? "ne.html" : "sitemap.xml", html);
}
