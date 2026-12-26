import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { openDatabase, SCHEMA_VERSION } from "../src/database";

const root = resolve(import.meta.dir, "../..");
const parent = join(root, ".artifacts/transit", new Date().toISOString().slice(0, 10));
let dir: string;
let source: string;
let backup: string;
let restored: string;

beforeEach(() => {
  mkdirSync(parent, { recursive: true });
  dir = mkdtempSync(join(parent, "backup-"));
  source = join(dir, "server.sqlite");
  backup = join(dir, "today's snapshot.sqlite");
  restored = join(dir, "restored.sqlite");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function cli(...args: string[]) {
  const result = Bun.spawnSync([process.execPath, join(root, "tools/backup.ts"), ...args], {
    cwd: dir,
  });
  if (result.exitCode === 0) return result.stdout.toString();
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).not.toContain(" at ");
  throw new Error(result.stderr.toString());
}

function revert(db: Database, version: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8) {
  if (version < 8) db.exec("DROP TABLE traffic");
  if (version < 7) db.exec("DROP TABLE contributions");
  if (version < 6) db.exec("DROP TABLE suggestions; DROP TABLE suggestion_boxes");
  if (version < 5) db.exec("ALTER TABLE vehicles DROP COLUMN mode");
  if (version < 4) db.exec("ALTER TABLE fixes DROP COLUMN shape_version");
  if (version < 3)
    db.exec(`ALTER TABLE vehicles DROP COLUMN revision;
    ALTER TABLE devices DROP COLUMN revision;`);
  if (version < 2) db.exec("DROP TABLE accounts");
  db.exec(`PRAGMA user_version=${version}`);
}

test("small WAL pages for new fleets and no changes to existing 4 KiB databases", () => {
  {
    using db = openDatabase(source, false);
    expect(db.query("PRAGMA page_size").get()).toEqual({ page_size: 1024 });
    expect(db.query("PRAGMA wal_autocheckpoint").get()).toEqual({ wal_autocheckpoint: 4000 });
    db.exec(`INSERT INTO vehicles(id,name,route_id) VALUES ('bus','Bus','B1');
      PRAGMA journal_mode=DELETE; PRAGMA page_size=4096; VACUUM`);
  }
  using existing = openDatabase(source, false);
  expect(existing.query("PRAGMA page_size").get()).toEqual({ page_size: 4096 });
  expect(existing.query("SELECT id FROM vehicles").get()).toEqual({ id: "bus" });
  expect(existing.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
  expect(existing.query("PRAGMA quick_check").get()).toEqual({ quick_check: "ok" });
});

test.each([2, 3, 4, 5, 6, 7, 8] as const)(
  "online v%i snapshot includes committed WAL rows only and restores independently",
  (version) => {
    using live = openDatabase(source, false);
    revert(live, version);
    live.exec(`PRAGMA wal_checkpoint(TRUNCATE);
    INSERT INTO vehicles(id,name,route_id) VALUES ('bus','Bus','B1');
    INSERT INTO accounts(username,password_hash) VALUES ('rider','hash');`);
    if (version >= 3) live.exec("UPDATE vehicles SET revision='original'");
    if (version >= 5) live.exec("UPDATE vehicles SET mode='bus'");
    live.exec("BEGIN IMMEDIATE; DELETE FROM vehicles;");
    expect(statSync(`${source}-wal`).size).toBeGreaterThan(0);
    expect(cli("backup", source, backup)).toContain(`live schema v${version}`);
    live.exec("COMMIT");
    expect(live.query("SELECT id FROM vehicles").get()).toBeNull();
    const original = readFileSync(backup);
    expect(cli("restore", backup, restored)).toContain(`live schema v${version}`);
    expect(readFileSync(backup)).toEqual(original);
    expect(readFileSync(restored)).toEqual(original);
    for (const name of [backup, restored]) expect(statSync(name).mode & 0o777).toBe(0o600);
    using db = openDatabase(restored, false);
    const revision = db
      .query<{ revision: string }, []>("SELECT revision FROM vehicles")
      .get()?.revision;
    if (version >= 3) expect(revision).toBe("original");
    else expect(revision).toMatch(/^[a-f0-9]{32}$/);
    expect(db.query("SELECT id FROM vehicles").get()).toEqual({ id: "bus" });
    expect(db.query("SELECT mode FROM vehicles").get()).toEqual({
      mode: version >= 5 ? "bus" : null,
    });
    expect(db.query("SELECT id FROM accounts WHERE username='rider'").get()).toEqual({ id: 2 });
    expect(db.query("SELECT COUNT(*) AS n FROM contributions").get()).toEqual({ n: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM traffic").get()).toEqual({ n: 0 });
  },
);

test("demo v1 stays v1 until server startup, with mode enforced both ways", () => {
  using db = openDatabase(source, true);
  revert(db, 1);
  expect(() => cli("backup", source, backup)).toThrow("mode");
  expect(cli("backup", source, backup, "--demo")).toContain("demo schema v1");
  expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 1 });
  expect(() => cli("restore", backup, restored)).toThrow("mode");
  expect(cli("restore", backup, restored, "--demo")).toContain("demo schema v1");
  using migrated = openDatabase(restored, true);
  expect(migrated.query("PRAGMA user_version").get()).toEqual({ user_version: SCHEMA_VERSION });
});

test("refuses existing destinations, dangling links and sidecar collisions", () => {
  openDatabase(source, false).close();
  writeFileSync(restored, "keep");
  symlinkSync(join(dir, "missing"), backup);
  for (const command of ["backup", "restore"]) {
    for (const target of [source, restored, backup]) {
      expect(() => cli(command, source, target)).toThrow("Destination exists");
    }
    expect(() => cli(command, source, `${source}-wal`)).toThrow("sidecar");
  }
  expect(readFileSync(restored, "utf8")).toBe("keep");
  writeFileSync(`${source}-journal`, "keep");
  expect(() => cli("restore", source, join(dir, "new"))).toThrow("sidecar");
  writeFileSync(`${dir}/new-shm`, "keep");
  expect(() => cli("backup", source, join(dir, "new"))).toThrow("sidecar");
  expect(existsSync(join(dir, "new"))).toBe(false);
});

test("invalid inputs leave no published or staged database", () => {
  expect(() => cli("restore", source)).toThrow("Usage");
  expect(() => cli("backup", source, backup, "--force")).toThrow("Usage");
  expect(() => cli("backup", source, backup)).toThrow();
  expect(existsSync(source)).toBe(false);
  writeFileSync(source, "corrupt");
  expect(() => cli("restore", source, restored)).toThrow();
  rmSync(source);
  const db = openDatabase(source, false);
  db.exec(`PRAGMA foreign_keys=OFF;
    INSERT INTO devices(id,token_hash,vehicle_id,assigned_at) VALUES ('d','h','missing',0)`);
  db.close();
  expect(() => cli("restore", source, restored)).toThrow("Foreign key");
  const invalid = new Database(source);
  invalid.exec("DROP TABLE fixes");
  invalid.close();
  expect(() => cli("restore", source, restored)).toThrow("schema");
  const future = new Database(source);
  future.exec("PRAGMA user_version=99");
  future.close();
  expect(() => cli("backup", source, backup)).toThrow("Unsupported database version");
  expect(readdirSync(dir).filter((name) => !name.startsWith("server.sqlite"))).toEqual([]);
});
