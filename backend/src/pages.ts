import { renameSync } from "node:fs";
import type { Roster } from "@aayo/transit";
import { Hono } from "hono";
import { manifestFiles } from "../../frontend/src/offline/files";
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
const save = (path: string, data: string) => Bun.write(output + path, data);
await save(
  "network.json",
  JSON.stringify({
    routes: network.routes,
    stops: [...network.stops.values()],
    demo: true,
    source: network.source,
    version: network.version,
  }),
);
await save(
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
await save(".nojekyll", "");
renameSync(`${output}index.html`, `${output}app.html`);
const shell = (await Bun.file(`${output}app.html`).text())
  .replaceAll('href="/about"', 'href="/aayo/"')
  .replaceAll('href="/ne"', 'href="/aayo/ne.html"');
await save("app.html", shell);
const manifest = manifestFiles(await Bun.file(`${output}offline.json`).json());
for (const file of manifest) {
  if (file.path === "/index.html") {
    file.path = "/app.html";
    file.bytes = Buffer.byteLength(shell);
    file.hash = Bun.SHA256.hash(shell, "hex");
  }
  file.path = `/aayo${file.path}`;
}
await save("offline.json", JSON.stringify(manifest));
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
  await save(path === "/about" ? "index.html" : path === "/ne" ? "ne.html" : "sitemap.xml", html);
}
