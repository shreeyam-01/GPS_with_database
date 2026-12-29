import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const destination = Bun.argv[2];
assert(destination, "Usage: bun tools/source-archive.ts OUTPUT_DIRECTORY");
const source = join(destination, "source");
mkdirSync(source);
const zip = join(destination, "source.zip");
// Git writes ZIP timestamps in local time. Match the Windows runner on every host.
const git = async (...args: string[]) => (await Bun.$`TZ=UTC git ${args}`.quiet()).text();
const revision = (await git("rev-parse", "HEAD")).trim();
// Git selects committed blobs (including dotfiles) and records the commit in
// the ZIP comment. Never glob a checkout containing local fleet state.
await git("archive", "--format=zip", "--prefix=Aayo/", "-o", zip, revision);
const file = Bun.file(zip);
assert.equal(await file.slice(-revision.length).text(), revision, "Wrong ZIP commit comment");
const archive = new Bun.Archive(file, { format: "zip" });
const tracked = (await git("ls-tree", "-r", "-z", "--name-only", revision))
  .split("\0")
  .filter(Boolean);
const files = await archive.files();
assert.equal(files.size, tracked.length);
for (const name of tracked) assert(files.has(`Aayo/${name}`), `Missing from source.zip: ${name}`);
await archive.extract(source);
for (const name of tracked) {
  const bytes = await Bun.file(join(source, "Aayo", name)).bytes();
  assert(
    Bun.deepEquals(bytes, await Bun.file(name).bytes()),
    `Source differs from checkout: ${name}`,
  );
}
console.log(`Verified ${files.size} files from ${revision} in source.zip`);
