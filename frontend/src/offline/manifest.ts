import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

/** Only follow static imports of the rider entries, fares and download screen.
 * Following all dynamic imports would also include the private dashboards. */
export function offlineFiles(): Plugin {
  return {
    name: "aayo-offline-files",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const names = new Set(["index.html"]);
        function include(name: string) {
          if (names.has(name)) return;
          names.add(name);
          const file = bundle[name];
          if (file.type === "chunk") {
            for (const dependency of file.imports) include(dependency);
            for (const css of file.viteMetadata?.importedCss ?? []) names.add(css);
          }
        }
        for (const file of Object.values(bundle)) {
          if (file.type === "chunk") {
            if (
              file.name === "app" ||
              file.name === "queries" ||
              file.facadeModuleId?.endsWith("/fares/Fares.tsx") ||
              file.facadeModuleId?.endsWith("/offline/Offline.tsx")
            )
              include(file.fileName);
          } else if (
            file.fileName.endsWith(".woff2") ||
            /^assets\/(valley|streets|detail|local|walk)-[a-f0-9]{16}\.json$/.test(file.fileName) ||
            /^assets\/footpaths-[\w-]+\.js$/.test(file.fileName)
          ) {
            names.add(file.fileName);
          }
        }
        function entry(name: string, body: Uint8Array | string) {
          const bytes = typeof body === "string" ? Buffer.byteLength(body) : body.byteLength;
          return { path: `/${name}`, bytes, hash: createHash("sha256").update(body).digest("hex") };
        }
        const files = [...names].sort().map((name) => {
          const file = bundle[name];
          return entry(name, file.type === "chunk" ? file.code : file.source);
        });
        files.push(
          entry("aayo.svg", readFileSync(new URL("../../public/aayo.svg", import.meta.url))),
        );
        this.emitFile({ type: "asset", fileName: "offline.json", source: JSON.stringify(files) });
      },
    },
  };
}
