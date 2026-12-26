import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const SCHEMA_VERSION = 8;
const schema = `
  CREATE TABLE settings (
    singleton INTEGER PRIMARY KEY CHECK (singleton=1),
    demo INTEGER NOT NULL CHECK (demo IN (0,1))
  ) STRICT;
  CREATE TABLE vehicles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    route_id TEXT NOT NULL,
    simulated INTEGER NOT NULL DEFAULT 0 CHECK (simulated IN (0,1))
  ) STRICT;
  CREATE TABLE devices (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    vehicle_id TEXT UNIQUE REFERENCES vehicles(id) ON DELETE RESTRICT,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
    simulated INTEGER NOT NULL DEFAULT 0 CHECK (simulated IN (0,1)),
    assigned_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE fixes (
    device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    recorded_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL,
    lon REAL NOT NULL,
    lat REAL NOT NULL,
    speed REAL NOT NULL,
    heading REAL NOT NULL,
    distance REAL NOT NULL,
    direction INTEGER NOT NULL CHECK (direction IN (-1,1)),
    off_route INTEGER NOT NULL CHECK (off_route IN (0,1))
  ) STRICT;
  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    action TEXT NOT NULL,
    subject TEXT NOT NULL
  ) STRICT;
`;

/** A database belongs permanently to one mode. Never seed demo rows into live data. */
export function openDatabase(filename: string, demo: boolean, practice = false) {
  if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const db = new Database(filename, { create: true, strict: true });
  try {
    // Most writes replace one small fix and one section aggregate. Smaller WAL
    // frames reduce repeated writes of neighbouring rows. Never rewrite an
    // existing operator file or change its page size as part of startup.
    if (
      filename !== ":memory:" &&
      db.query<{ page_count: number }, []>("PRAGMA page_count").get()?.page_count === 0
    )
      db.exec("PRAGMA page_size=1024");
    db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA temp_store=MEMORY;");
    db.transaction(() => {
      const current = db.query<{ user_version: number }, []>("PRAGMA user_version").get();
      const marked = !!db
        .query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='practice_worker'")
        .get();
      if ((practice && demo) || (current?.user_version && practice !== marked))
        throw new Error("Local practice fleets require their own database.");
      if (!current?.user_version) {
        if (db.query("SELECT 1 FROM sqlite_schema WHERE type='table' LIMIT 1").get()) {
          throw new Error("Use an empty database or an existing Aayo database.");
        }
        db.exec(schema);
        db.run("INSERT INTO settings VALUES (1, ?)", [Number(demo)]);
        if (practice)
          db.exec(
            "CREATE TABLE practice_worker(singleton INTEGER PRIMARY KEY CHECK(singleton=1),enabled INTEGER NOT NULL,seed_hash TEXT NOT NULL) STRICT;",
          );
      } else if (current.user_version < 1 || current.user_version > SCHEMA_VERSION) {
        throw new Error(`Unsupported database version: ${current.user_version}`);
      }
      const settings = db
        .query<{ demo: number }, []>("SELECT demo FROM settings WHERE singleton=1")
        .get();
      if (settings?.demo !== Number(demo))
        throw new Error("Demo and live modes require separate databases.");
      if ((current?.user_version ?? 0) < 2) {
        // Never reuse a deleted rider's identity. Only the reserved operator has
        // external credentials; its row stores preferences, just like a rider's.
        db.exec(`
          CREATE TABLE accounts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL COLLATE NOCASE UNIQUE,
            password_hash TEXT,
            preferences TEXT,
            CHECK ((username='admin') = (password_hash IS NULL))
          ) STRICT;
          INSERT INTO accounts(username) VALUES ('admin');
        `);
      }
      if ((current?.user_version ?? 0) < 3) {
        // Revisions change on operator edits only, never on routine GPS reports.
        db.exec(`
          ALTER TABLE vehicles ADD COLUMN revision TEXT NOT NULL DEFAULT '';
          ALTER TABLE devices ADD COLUMN revision TEXT NOT NULL DEFAULT '';
          UPDATE vehicles SET revision=lower(hex(randomblob(16)));
          UPDATE devices SET revision=lower(hex(randomblob(16)));
        `);
      }
      if ((current?.user_version ?? 0) < 4) {
        // A legacy fix with no recorded geometry needs a single rematch.
        db.exec("ALTER TABLE fixes ADD COLUMN shape_version TEXT NOT NULL DEFAULT ''");
      }
      if ((current?.user_version ?? 0) < 5) {
        // Only the fleet store has the operator catalogue to classify older vehicles.
        db.exec(`
          ALTER TABLE vehicles ADD COLUMN mode TEXT CHECK(mode IN ('bus','micro','minibus','tempo'));
        `);
      }
      if ((current?.user_version ?? 0) < 6) {
        // One recipient at a time. Delivered notes belong to the original
        // account independently of subsequent vehicle or inbox changes.
        db.exec(`
          CREATE TABLE suggestion_boxes (
            id TEXT PRIMARY KEY,
            vehicle_id TEXT NOT NULL UNIQUE REFERENCES vehicles(id) ON DELETE CASCADE,
            owner_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            office TEXT,
            public_key TEXT,
            invited_at INTEGER NOT NULL
          ) STRICT;
          CREATE INDEX boxes_by_owner ON suggestion_boxes(owner_id);
          CREATE TABLE suggestions (
            id TEXT PRIMARY KEY,
            owner_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            box_id TEXT NOT NULL,
            vehicle_id TEXT NOT NULL,
            route_id TEXT NOT NULL,
            sent_at INTEGER NOT NULL,
            envelope TEXT
          ) STRICT;
          CREATE INDEX notes_by_owner ON suggestions(owner_id, sent_at, id);
          CREATE INDEX notes_by_box ON suggestions(box_id, sent_at);
          CREATE INDEX notes_by_time ON suggestions(sent_at);
        `);
      }
      if ((current?.user_version ?? 0) < 7) {
        db.exec(`
          CREATE TABLE contributions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            submitted_at INTEGER NOT NULL,
            fingerprint TEXT NOT NULL UNIQUE,
            proposal TEXT,
            status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed','dismissed')),
            decided_at INTEGER,
            CHECK((status='dismissed') = (proposal IS NULL)),
            CHECK((status='pending') = (decided_at IS NULL))
          ) STRICT;
          CREATE INDEX contributions_by_time ON contributions(submitted_at);
          CREATE INDEX contributions_by_status ON contributions(status,id);
        `);
      }
      if ((current?.user_version ?? 0) < 8) {
        db.exec(`
          CREATE TABLE traffic (
            bucket INTEGER NOT NULL, network TEXT NOT NULL, route TEXT NOT NULL,
            direction INTEGER NOT NULL, section INTEGER NOT NULL,
            metres REAL NOT NULL, elapsed INTEGER NOT NULL, samples INTEGER NOT NULL,
            PRIMARY KEY(bucket,network,route,direction,section)
          ) STRICT, WITHOUT ROWID;
          CREATE INDEX traffic_history ON traffic(network,route,direction,section,bucket);
        `);
      }
      db.exec(`PRAGMA user_version=${SCHEMA_VERSION}`);
    }).immediate();
    db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;");
    // Keep the checkpoint threshold close to the old 1,000 × 4 KiB budget.
    // A larger WAL mostly moved stalls beyond p99 and spaced syncs further
    // apart under NORMAL. See the replay in docs/capacity.md.
    if (db.query<{ page_size: number }, []>("PRAGMA page_size").get()?.page_size === 1024)
      db.exec("PRAGMA wal_autocheckpoint=4000");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
