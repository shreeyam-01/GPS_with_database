import { createHmac, randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Fleet } from "@aayo/transit";
import { DEFAULT_DEMO_FLEET, type Settings, settings } from "./config";
import type { FleetStore } from "./fleet";
import { digest, issueToken } from "./pairing";
import { roadService } from "./road-service";

function localKey(path: string) {
  if (!existsSync(path)) writeFileSync(path, `${issueToken()}\n`, { flag: "wx", mode: 0o600 });
  const file = lstatSync(path);
  if (!file.isFile() || (process.platform !== "win32" && file.mode & 0o077))
    throw new Error(`Keep ${path} private (regular file, mode 0600).`);
  return readFileSync(path, "utf8").trim();
}

// This mode deliberately ignores production HOST, DB_PATH, NETWORK_PATH and credentials.
export async function practiceSettings(env: Record<string, string | undefined>): Promise<Settings> {
  const root = resolve(env.PRACTICE_DIR || "data/practice");
  const binary = resolve(process.platform === "win32" ? "dist/aayo-gps.exe" : "dist/aayo-gps");
  if (!existsSync(binary)) throw new Error("Build the worker with bun run build:worker first.");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const directory = lstatSync(root);
  if (!directory.isDirectory() || (process.platform !== "win32" && directory.mode & 0o077))
    throw new Error("Keep PRACTICE_DIR private (directory, mode 0700).");
  const password = join(root, "operator-password");
  const config = await settings(
    {
      PORT: env.PORT ?? "31846",
      DB_PATH: join(root, "fleet.sqlite"),
      ADMIN_PASSWORD: localKey(password),
    },
    false,
  );
  const seed = localKey(join(root, "sender-key"));
  if (!/^[A-Za-z0-9_-]{43}$/.test(seed)) throw new Error("Invalid practice sender key.");
  console.log(`Local operator: admin · password file: ${password}`);
  return { ...config, practice: { seed, binary } };
}

const tokenFor = (seed: string, id: string) =>
  createHmac("sha256", seed).update(id).digest("base64url");

/** One-time registration. These are ordinary editable assignments in an isolated database.
 * Never re-enrol a deleted, rotated or paired device, even after a restart. */
export function registerPractice(store: FleetStore, seed: string) {
  const { db, network } = store;
  if (network.demo || !network.simulation) throw new Error("Local practice catalogue required.");
  return db
    .transaction(() => {
      const existing = db
        .query<{ enabled: number; seed_hash: string }, []>(
          "SELECT enabled,seed_hash FROM practice_worker",
        )
        .get();
      if (existing) {
        if (existing.seed_hash !== digest(seed))
          throw new Error("Restore the matching practice sender key.");
        return Boolean(existing.enabled);
      }
      const { registered } = roadService({ ...network, demo: true }, DEFAULT_DEMO_FLEET);
      const vehicle = db.query(
        "INSERT INTO vehicles(id,name,route_id,mode,revision) VALUES(?,?,?,?,lower(hex(randomblob(16))))",
      );
      const device = db.query(
        "INSERT INTO devices(id,token_hash,vehicle_id,assigned_at,revision) VALUES(?,?,?,?,lower(hex(randomblob(16))))",
      );
      const now = Date.now();
      for (const unit of registered) {
        const { name, routeId } = unit.vehicle;
        const id = unit.vehicle.id.replace("demo-", "ktm-");
        const gps = unit.deviceId.replace("demo-", "");
        const line = network.lines.get(routeId);
        if (!line) throw new Error("Unknown practice route.");
        vehicle.run(id, name, routeId, line.route.mode);
        if (!unit.untracked) device.run(gps, digest(tokenFor(seed, gps)), id, now);
      }
      db.run("INSERT INTO practice_worker VALUES(1,1,?)", [digest(seed)]);
      return true;
    })
    .immediate();
}

export function assignments(store: FleetStore, seed: string) {
  const rows = store.db
    .query<
      {
        deviceId: string;
        routeId: string;
        revision: string;
        hash: string;
        distance: number | null;
        direction: 1 | -1 | null;
        recorded: number | null;
      },
      []
    >(
      `SELECT d.id AS deviceId,v.route_id AS routeId,d.revision,d.token_hash AS hash,
    f.distance,f.direction,f.recorded_at AS recorded FROM devices d
    JOIN vehicles v ON v.id=d.vehicle_id LEFT JOIN fixes f ON f.device_id=d.id AND f.off_route=0
    WHERE d.enabled=1 ORDER BY d.id`,
    )
    .all();
  return rows.flatMap(({ deviceId, routeId, revision, hash, distance, direction, recorded }) => {
    const token = tokenFor(seed, deviceId);
    if (digest(token) !== hash) return [];
    const resume =
      distance !== null && direction && recorded ? { distance, direction, recorded } : undefined;
    return [{ deviceId, routeId, revision, token, resume }];
  });
}

type Status = NonNullable<Fleet["worker"]>;
function spawnWorker(binary: string) {
  return Bun.spawn([binary, "--managed"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit",
    env: {},
  });
}

/** Only the parent has fleet access. Pass credentials down a private pipe, without
 * any environment inheritance. An EOF also stops the sender if the parent dies. */
export class PracticeWorker {
  private enabled: boolean;
  private state: Status["state"] = "paused";
  private child?: ReturnType<typeof spawnWorker>;
  private retry?: ReturnType<typeof setTimeout>;
  private revision = -1;
  private labels?: { revision: number; ids: Set<string> };
  private signature = "";
  constructor(
    private store: FleetStore,
    private origin: string,
    private config: NonNullable<Settings["practice"]>,
  ) {
    this.enabled = registerPractice(store, config.seed);
  }
  status(): Status {
    return { enabled: this.enabled, state: this.state };
  }
  fleet(time: number) {
    const data = this.store.fleet(time);
    // Keep the label on disabled and unassigned devices too. Cache only the
    // IDs until a fleet edit, never the derived credentials.
    if (this.labels?.revision !== this.store.revision) {
      const rows = this.store.db
        .query<{ id: string; hash: string }, []>("SELECT id,token_hash AS hash FROM devices")
        .all();
      const ids = new Set(
        rows.flatMap(({ id, hash }) =>
          digest(tokenFor(this.config.seed, id)) === hash ? [id] : [],
        ),
      );
      this.labels = { revision: this.store.revision, ids };
    }
    for (const d of data.devices) if (this.labels.ids.has(d.id)) d.managed = true;
    return { ...data, worker: this.status() };
  }
  add(vehicleId: string, now: number, revision?: string) {
    const id = `gps-${randomBytes(6).toString("hex")}`;
    this.store.addPracticeDevice(id, vehicleId, tokenFor(this.config.seed, id), now, revision);
    return { id };
  }
  set(enabled: boolean) {
    if (enabled === this.enabled) return;
    this.store.setPracticeEnabled(enabled);
    this.enabled = enabled;
    if (enabled) this.sync();
    else this.stop();
  }
  stop() {
    clearTimeout(this.retry);
    this.retry = undefined;
    this.revision = -1;
    this.signature = "";
    this.state = "paused";
    const child = this.child;
    this.child = undefined;
    if (child && child.exitCode === null && child.signalCode === null) child.kill();
  }
  private restart() {
    this.stop();
    this.state = "retrying";
    console.warn("GPS worker unavailable. Retrying in 5 seconds.");
    this.retry = setTimeout(() => {
      this.retry = undefined;
      this.sync();
    }, 5000);
  }
  sync() {
    if (!this.enabled || this.retry || this.revision === this.store.revision) return;
    try {
      const devices = assignments(this.store, this.config.seed);
      this.revision = this.store.revision;
      if (!devices.length) {
        this.stop();
        this.state = "empty";
        this.revision = this.store.revision;
        return;
      }
      const signature = devices.map((d) => d.revision).join(",");
      if (signature === this.signature) return;
      this.signature = signature;
      if (!this.child) {
        const child = spawnWorker(this.config.binary);
        this.child = child;
        this.state = "starting";
        void child.exited.then(() => {
          if (this.child === child) this.restart();
        });
        void child.stdout
          .getReader()
          .read()
          .then(({ done }) => {
            if (this.child === child && !done) this.state = "running";
          })
          .catch(() => {
            if (this.child === child) this.restart();
          });
      }
      const child = this.child;
      const written = child.stdin.write(
        `${JSON.stringify({ origin: this.origin, version: this.store.network.version, devices })}\n`,
      );
      void Promise.all([written, child.stdin.flush()]).catch(() => {
        if (this.child === child) this.restart();
      });
    } catch {
      this.restart();
    }
  }
}
