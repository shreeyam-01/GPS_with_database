import { readdirSync, utimesSync } from "node:fs";
import { join } from "node:path";

// Bun 1.5.0 embeds each --asset file's modification time in the executable.
// Give identical Vite output the same timestamp on each portable build.
const stamp = new Date("2000-01-01T00:00:00Z");
for (const entry of readdirSync("frontend/dist", { recursive: true, withFileTypes: true })) {
  if (entry.isFile()) utimesSync(join(entry.parentPath, entry.name), stamp, stamp);
}
