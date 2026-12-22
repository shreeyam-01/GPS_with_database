import { Database } from "bun:sqlite";
import {
  chmodSync,
  constants,
  copyFileSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { openDatabase, SCHEMA_VERSION } from "../backend/src/database";

const usage = "Usage: bun tools/backup.ts <backup|restore> SOURCE DESTINATION [--demo]";

function checkSidecars(path: string) {
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    if (lstatSync(path + suffix, { throwIfNoEntry: false })) {
      throw new Error(`SQLite sidecar exists: ${path + suffix}. Use a fresh path.`);
    }
  }
}

function definitions(db: Database) {
  return db
    .query<{ sql: string }, []>(
      `SELECT sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND sql IS NOT NULL
       ORDER BY type, name`,
    )
    .all()
    .map(({ sql }) => sql.replace(/\s+/g, " "))
    .join("\n");
}

function schemaVersion(db: Database) {
  const version = db.query<{ user_version: number }, []>("PRAGMA user_version").get()?.user_version;
  if (!version || version < 1 || version > SCHEMA_VERSION)
    throw new Error(`Unsupported database version: ${version}`);
  return version;
}

function verify(db: Database, demo: boolean) {
  const version = schemaVersion(db);

  // Only initialize a disposable reference. Opening the input with openDatabase
  // would migrate v1 or silently initialize an empty file.
  using reference = openDatabase(":memory:", demo);
  if (version < 8) reference.exec("DROP TABLE traffic");
  if (version < 7) reference.exec("DROP TABLE contributions");
  if (version < 6) reference.exec("DROP TABLE suggestions; DROP TABLE suggestion_boxes");
  if (version < 5) reference.exec("ALTER TABLE vehicles DROP COLUMN mode");
  if (version < 4) reference.exec("ALTER TABLE fixes DROP COLUMN shape_version");
  if (version < 3) {
    reference.exec(`ALTER TABLE vehicles DROP COLUMN revision;
      ALTER TABLE devices DROP COLUMN revision;`);
  }
  if (version === 1) reference.exec("DROP TABLE accounts");
  if (definitions(db) !== definitions(reference)) throw new Error("Unexpected Aayo schema.");
  if (
    db.query<{ demo: number }, []>("SELECT demo FROM settings WHERE singleton=1").get()?.demo !==
    Number(demo)
  ) {
    throw new Error("Expected a matching database mode (live by default, --demo for demo).");
  }
  if (version >= 2 && !db.query("SELECT 1 FROM accounts WHERE username='admin'").get()) {
    throw new Error("Missing admin account.");
  }
  if (
    db.query<{ integrity_check: string }, []>("PRAGMA integrity_check").get()?.integrity_check !==
    "ok"
  ) {
    throw new Error("SQLite integrity check failed.");
  }
  if (db.query("PRAGMA foreign_key_check").get()) throw new Error("Foreign key check failed.");
  return version;
}

function run(args: string[]) {
  const [command, input, output, flag] = args;
  if (
    (command !== "backup" && command !== "restore") ||
    !input ||
    !output ||
    input.startsWith("-") ||
    output.startsWith("-") ||
    (args.length !== 3 && !(args.length === 4 && flag === "--demo"))
  )
    throw new Error(usage);

  const demo = flag === "--demo";
  const source = resolve(input);
  const target = resolve(output);
  if (!lstatSync(source).isFile()) throw new Error("Source must be a regular file, not a symlink.");
  if (lstatSync(target, { throwIfNoEntry: false }))
    throw new Error(`Destination exists: ${target}`);
  if (/-(wal|shm|journal)$/i.test(target))
    throw new Error("Destination resembles a SQLite sidecar.");
  checkSidecars(target);

  const dir = mkdtempSync(join(dirname(target), ".aayo-"));
  const staged = join(dir, "snapshot.sqlite");
  try {
    if (command === "backup") {
      using live = new Database(source, { readonly: true });
      live.exec("PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF");
      verify(live, demo);
      live.run("VACUUM INTO ?", [staged]);
    } else {
      checkSidecars(source);
      copyFileSync(source, staged, constants.COPYFILE_EXCL);
    }
    chmodSync(staged, 0o600);
    const version = verifySnapshot(staged, demo);
    checkSidecars(target);
    // A same-filesystem hard link publishes a complete file and fails atomically
    // if another process claimed the name during validation.
    linkSync(staged, target);
    console.log(`Verified ${command}: ${demo ? "demo" : "live"} schema v${version} → ${target}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function verifySnapshot(path: string, demo: boolean) {
  using db = new Database(path, { readonly: true });
  db.exec("PRAGMA trusted_schema=OFF");
  return verify(db, demo);
}

if (import.meta.main) {
  try {
    run(Bun.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
