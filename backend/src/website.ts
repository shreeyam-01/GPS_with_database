import type { TransitIndex } from "@aayo/transit";
import type { Hono } from "hono";
import { html } from "hono/html";
import { resource } from "./responses";

/** Pre-render the public guide at startup. Only catalogue text enters the HTML.
 * Keep trip searches, positions, accounts and device data out of crawlable URLs. */
export async function website(app: Hono, index: TransitIndex, origin: string) {
  const encode = new TextEncoder();
  for (const ne of [false, true]) {
    const t = (en: string, np: string) => (ne ? np : en);
    const lang = ne ? "ne" : "en";
    const path = ne ? "/ne" : "/about";
    const title = t(
      "Kathmandu bus routes, stops and arrival times | Aayo",
      "काठमाडौंका बस मार्ग, बिसौनी र आगमन समय | आयो",
    );
    const description = t(
      "Find local buses, minibuses, microbuses and tempos. Compare direct rides and transfers, check fare rules and save the Kathmandu map for offline use.",
      "बस, मिनीबस, माइक्रोबस र टेम्पो खोज्नुहोस्। सिधा र सवारी बदल्ने यात्रा तुलना गर्नुहोस्, भाडा हेर्नुहोस् र नक्सा अफलाइन राख्नुहोस्।",
    );
    const page = await html`<!doctype html>
      <html lang="${lang}"><head>
      <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${title}</title><meta name="description" content="${description}">
      <link rel="icon" href="/aayo.svg"><link rel="canonical" href="${origin}${path}">
      <link rel="alternate" hreflang="en" href="${origin}/about">
      <link rel="alternate" hreflang="ne" href="${origin}/ne">
      <meta property="og:title" content="${title}"><meta property="og:type" content="website">
      <meta property="og:description" content="${description}"><meta property="og:url" content="${origin}${path}">
      <style>
        *{box-sizing:border-box}body{margin:auto;max-width:1120px;padding:0 5vw 4rem;font:1rem/1.6 system-ui,sans-serif;color:#152439;overflow-wrap:anywhere}
        nav,nav a,.actions{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}
        nav{justify-content:space-between;border-bottom:1px solid #dce5f2;padding:1rem 0}
        a{font-weight:650;color:#154fbf;text-underline-offset:.24em;overflow-wrap:anywhere}
        nav a:first-child{font-size:1.5rem;color:inherit;text-decoration:none;gap:.5rem}
        header{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:2rem;margin:3rem 0 2rem}
        h1{font-size:clamp(2.2rem,5vw,4rem);letter-spacing:-.04em;line-height:1.15;margin:0}
        :lang(ne) h1{line-height:1.38;letter-spacing:normal}
        p,small{color:#425571}header p{font-size:1.12rem;margin:1.4rem 0}
        header img{width:100%;height:auto;border-radius:1.5rem}
        .go{background:#155bea;color:white;text-decoration:none;padding:.8rem 1.2rem;border-radius:.85rem}
        section,ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem}
        section a{background:#f2f6fc;padding:1.1rem;border-radius:1rem;text-decoration:none}
        section a:hover,li a:hover{text-decoration:underline}
        small{display:block;font-weight:400;margin-top:.4rem;font-size:.94rem}
        ul{padding:0;list-style:none;gap:.5rem 1.2rem}li a{display:block;padding:.65rem 0;border-bottom:1px solid #dce5f2;text-decoration:none}
        h2{margin:2rem 0 0;scroll-margin-top:1rem}footer{margin-top:2rem}
        .jump,footer a{display:inline-flex;align-items:center;min-height:44px}
        .jump{margin-top:.6rem}footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:1rem}
        @media(max-width:720px){nav{row-gap:.5rem}nav small{order:1;flex-basis:100%}header{grid-template-columns:1fr;margin-top:2rem}header img{max-height:16rem;object-fit:cover}}
      </style></head><body>
      <nav id="top"><a href="/?lang=${lang}"><img alt="" src="/aayo.svg" width="40" height="40">Aayo</a>
      ${index.demo || index.simulation ? html`<small>${t("Simulation · check service and fares with the operator", "सिमुलेसन · सेवा र भाडा सञ्चालकसँग पक्का गर्नुहोस्")}</small>` : ""}
      <a lang="${ne ? "en" : "ne"}" href="${ne ? "/about" : "/ne"}">${ne ? "English" : "नेपाली"}</a></nav>
      <main><header><div><h1>${t("Where can I catch a bus in Kathmandu?", "काठमाडौंमा कुन ठाउँबाट बस चढ्ने?")}</h1>
      <p>${description}</p><div class="actions"><a class="go" href="/plan?lang=${lang}">${t("Plan a trip", "यात्रा योजना")}</a>
      <a href="/?lang=${lang}">${t("Open the map", "नक्सा खोल्नुहोस्")}</a></div>
      <a class="jump" href="#routes">${t(`Browse all ${index.lines.size} routes`, `सबै ${index.lines.size} मार्ग हेर्नुहोस्`)} ↓</a>
      </div><img src="/valley-ride.svg" width="1200" height="800" alt=""></header>
      <section>
      <a href="/fares?lang=${lang}">${t("Fares and discounts", "भाडा र छुट")} →<small>${t("Check the distance bands and which ID to bring.", "दूरीअनुसारको भाडा र आवश्यक परिचयपत्र हेर्नुहोस्।")}</small></a>
      <a href="/offline?lang=${lang}">${t("Travel offline", "अफलाइन यात्रा")} →<small>${t("Save stops and streets. Live arrivals need internet.", "बिसौनी र सडक सुरक्षित राख्नुहोस्। हालको समय हेर्न इन्टरनेट चाहिन्छ।")}</small></a>
      <a href="/contribute?lang=${lang}">${t("Missing a route?", "मार्ग छुट्यो?")} →<small>${t("Send a stop, route or frequency for review.", "समीक्षाका लागि बिसौनी, मार्ग वा समय पठाउनुहोस्।")}</small></a>
      </section>
      <h2 id="routes" tabindex="-1">${t(`${index.lines.size} routes · ${index.stops.size} stops`, `${index.lines.size} मार्ग · ${index.stops.size} बिसौनी`)}</h2>
      <p>${t("Choose a route for both directions. Check the destination sign before boarding. GPS estimates cover reporting vehicles only.", "दुवै दिशा हेर्न मार्ग छान्नुहोस्। चढ्नुअघि गन्तव्यको बोर्ड हेर्नुहोस्। जीपीएस अनुमान विवरण पठाउने सवारीको मात्र हो।")}</p>
      ${!index.demo && index.source === "pilot" ? html`<p>${t("Pilot stops, frequencies and fares are examples. Confirm service with the operator.", "नमुना बिसौनी, समय र भाडा सञ्चालकसँग पक्का गर्नुहोस्।")}</p>` : ""}
      <ul>${[...index.lines.values()].map(({ route, stops }) => {
        const first = stops[0],
          last = stops[stops.length - 1];
        return html`<li><a href="/routes?lang=${lang}&amp;line=${route.id}">${route.code} · ${t(first.name, first.nameNe)} ↔ ${t(last.name, last.nameNe)}</a></li>`;
      })}</ul></main>
      <footer><a href="#top">↑ ${t("Back to top", "माथि जानुहोस्")}</a><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors · ODbL</a></footer>
      </body></html>`;
    const guide = resource(encode.encode(page.toString()), "text/html; charset=utf-8");
    app.get(path, guide);
    app.get(`${path}/`, guide);
  }
  app.get("/sitemap.xml", (c) =>
    c.body(
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/about</loc></url><url><loc>${origin}/ne</loc></url></urlset>`,
      200,
      { "Content-Type": "application/xml" },
    ),
  );
  app.get("/robots.txt", (c) =>
    c.text(`User-agent: *\nDisallow: /api/\nDisallow: /*?\nSitemap: ${origin}/sitemap.xml\n`),
  );
}
