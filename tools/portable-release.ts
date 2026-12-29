import assert from "node:assert/strict";

const executable = "Aayo-Demo.exe";
const binary = () => Bun.file(`dist/${executable}`);
const checksum = async () => Bun.SHA256.hash(await binary().bytes(), "hex");
const notices = "https://raw.githubusercontent.com/oven-sh/bun/bun-v1.5.0/LICENSE.md";
const digest = "16f24303cf09bbea532339982d76693e126fc8baa86238279419fa86926eb1ff";

async function packageDemo(source: string) {
  const response = await fetch(notices, { signal: AbortSignal.timeout(30_000) });
  assert(response.ok, "Could not download the pinned Bun notices");
  const license = await response.bytes();
  assert.equal(Bun.SHA256.hash(license, "hex"), digest, "Unexpected Bun notices");
  const hash = await checksum();
  const files = {
    [executable]: binary(),
    "SHA256.txt": `${hash}  ${executable}\n`,
    "START-HERE.txt": Bun.file("docs/windows.md"),
    "Aayo-LICENSE.txt": Bun.file("LICENSE"),
    "licenses.txt": Bun.file("frontend/dist/licenses.txt"),
    "Hono-LICENSE.txt": Bun.file("backend/node_modules/hono/LICENSE"),
    "Zod-LICENSE.txt": Bun.file("backend/node_modules/zod/LICENSE"),
    "Bun-LICENSE.md": license,
    "source.zip": Bun.file(source),
  };
  const path = "dist/Aayo-Windows-x64.zip";
  await Bun.Archive.write(path, files, { format: "zip" });
  const packed = await new Bun.Archive(Bun.file(path), { format: "zip" }).files();
  assert.equal(packed.size, Object.keys(files).length);
  for (const [name, original] of Object.entries(files)) {
    const entry = packed.get(name);
    assert(entry?.size, `Missing or empty ${name}`);
    const bytes = original instanceof Blob ? await original.bytes() : original;
    assert.equal(Bun.SHA256.hash(await entry.bytes(), "hex"), Bun.SHA256.hash(bytes, "hex"), name);
  }
  console.log(`${hash}  ${executable}`);
  console.log(`Verified all ${packed.size} entries in ${path}`);
}

if (Bun.argv[2] === "--rebuild") {
  await Bun.$`bun run build:portable`;
  const first = await checksum();
  await Bun.$`bun run build:portable`;
  assert.equal(await checksum(), first, "Rebuilding the same demo changed the executable");
  console.log(`Both Windows builds matched: ${first}`);
} else {
  assert(Bun.argv[2], "Pass the tested source.zip path or --rebuild");
  await packageDemo(Bun.argv[2]);
}
