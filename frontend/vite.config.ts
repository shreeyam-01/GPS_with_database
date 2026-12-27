import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { mapAssets } from "./map-assets.ts";
import { offlineFiles } from "./src/offline/manifest.ts";

const licenses = "licenses.txt";
const resolve = createRequire(import.meta.url).resolve;

export default defineConfig({
  build: {
    license: { fileName: licenses },
    // Preserve both HTML module entries. A single wrapper that imports
    // both would wait for React before starting the public data requests.
    modulePreload: { polyfill: false },
    rolldownOptions: {
      input: {
        index: resolve("./index.html"),
        queries: resolve("./src/queries.ts"),
        app: resolve("./src/main.tsx"),
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    mapAssets(),
    offlineFiles(),
    {
      name: "aayo-asset-licenses",
      apply: "build",
      // Vite collects JavaScript licenses. Include fonts and generated styles as well.
      generateBundle: {
        order: "post",
        handler(_, bundle) {
          const file = bundle[licenses];
          if (file?.type !== "asset" || typeof file.source !== "string")
            throw new Error("Missing browser dependency notices");
          const application = readFileSync(new URL("../LICENSE", import.meta.url), "utf8");
          file.source = `${application}\n# Third-party notices\n\n${file.source}`;
          for (const name of [
            "@fontsource-variable/inter",
            "@fontsource-variable/noto-sans-devanagari",
            "tailwindcss",
          ]) {
            const dir = dirname(resolve(`${name}/package.json`));
            file.source += `\n## ${name}\n\n${readFileSync(join(dir, "LICENSE"), "utf8")}\n`;
          }
          // qrcode.react's package notice refers to its bundled generator's
          // separate MIT license, which isn't in the published npm tarball.
          file.source += `\n## qrcodegen\n\n${readFileSync(new URL("./qrcodegen.LICENSE", import.meta.url), "utf8")}`;
        },
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:3000",
      "/healthz": "http://127.0.0.1:3000",
      "^/(about|ne|sitemap\\.xml|robots\\.txt)$": "http://127.0.0.1:3000",
    },
  },
});
