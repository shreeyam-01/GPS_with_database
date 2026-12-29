import type { Database } from "bun:sqlite";
import { createHash, randomBytes, randomInt } from "node:crypto";
import type { PairedSender, PairingCode, SenderAssignment, TransitIndex } from "@aayo/transit";
import { Problem } from "./errors";

export const issueToken = () => randomBytes(32).toString("base64url");
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const CODE_MS = 5 * 60_000;
export const SENDER_MS = 12 * 3600_000;

type Assigned = { deviceId: string; revision: string; id: string; name: string; routeId: string };
const assigned = `
  SELECT d.id AS deviceId,d.revision,v.id,v.name,v.route_id AS routeId
  FROM devices d JOIN vehicles v ON v.id=d.vehicle_id
  WHERE d.enabled=1 AND d.simulated=0 AND v.simulated=0`;
const unavailable = () => new Problem(401, "Code expired, invalid or already used.");

/** Connection-local tables never enter a fleet backup. Revisions bind codes
 * and short-lived credentials to the assignment the operator selected. */
export class Pairing {
  private readonly failures: number[] = [];

  constructor(
    private readonly db: Database,
    private readonly network: TransitIndex,
  ) {
    db.exec(`
      CREATE TEMP TABLE IF NOT EXISTS sender_codes (
        device_id TEXT PRIMARY KEY, revision TEXT NOT NULL,
        code_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE TEMP TABLE IF NOT EXISTS sender_sessions (
        device_id TEXT PRIMARY KEY, revision TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL
      ) STRICT;
    `);
  }

  private details({ deviceId, revision, id, name, routeId }: Assigned): SenderAssignment {
    const line = this.network.lines.get(routeId);
    if (!line) throw new Problem(409, "Vehicle route unavailable.");
    return {
      deviceId,
      revision,
      vehicle: { id, name, routeId },
      demo: this.network.demo,
      route: {
        code: line.route.code,
        mode: line.route.mode,
        from: line.stops[0],
        to: line.stops[line.stops.length - 1],
      },
    };
  }

  verify(deviceId: string, token: string) {
    const row = this.db
      .query<Assigned, [string, string]>(`${assigned} AND d.id=? AND d.token_hash=?`)
      .get(deviceId, digest(token));
    if (!row) throw new Problem(401, "Check the device token and assignment.");
    return this.details(row);
  }

  issue(id: string, now: number): PairingCode {
    const current = this.db.query<Assigned, [string]>(`${assigned} AND d.id=?`).get(id);
    if (!current) throw new Problem(409, "Enable and assign the device first.");
    this.prune(now);
    this.db.run("DELETE FROM temp.sender_codes WHERE device_id=?", [id]);
    const count = this.db
      .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM temp.sender_codes")
      .get();
    if (count && count.n >= 64) throw new Problem(429, "Wait for an existing code to expire.");
    const expiresAt = now + CODE_MS;
    for (;;) {
      const code = randomInt(10_000_000_000).toString().padStart(10, "0");
      const result = this.db.run("INSERT OR IGNORE INTO temp.sender_codes VALUES(?,?,?,?)", [
        id,
        current.revision,
        digest(code),
        expiresAt,
      ]);
      if (result.changes) return { code, expiresAt, revision: current.revision };
    }
  }

  cancel(id: string, code: string) {
    const { changes } = this.db.run(
      "DELETE FROM temp.sender_codes WHERE device_id=? AND code_hash=?",
      [id, digest(code)],
    );
    if (!changes) throw new Problem(409, "This code is no longer active.");
  }

  // Bound failed claims globally, independent of proxy headers. The operator
  // never needs to tell a driver the long-term hardware credential.
  redeem(code: string, now: number, audit: (id: string) => void): PairedSender {
    while (this.failures.length && this.failures[0] <= now - 60_000) this.failures.shift();
    if (this.failures.length >= 20) throw new Problem(429, "Wait a minute before trying again.");
    return this.db
      .transaction(() => {
        const codeHash = digest(code);
        const row = this.db
          .query<Assigned, [string, number]>(
            `${assigned}
        AND EXISTS (SELECT 1 FROM temp.sender_codes c WHERE c.device_id=d.id
          AND c.revision=d.revision AND c.code_hash=? AND c.expires_at>?)`,
          )
          .get(codeHash, now);
        if (!row) {
          this.failures.push(now);
          throw unavailable();
        }
        const id = row.deviceId;
        this.db.run("DELETE FROM temp.sender_codes WHERE device_id=?", [id]);
        // Exactly one sender. Neither the old hardware token nor a previous
        // browser can keep publishing after this code has been claimed.
        const revision = randomBytes(16).toString("hex");
        this.db.run("UPDATE devices SET token_hash=?,revision=?,assigned_at=? WHERE id=?", [
          digest(issueToken()),
          revision,
          now,
          id,
        ]);
        this.db.run("DELETE FROM fixes WHERE device_id=?", [id]);
        const token = issueToken();
        const expiresAt = now + SENDER_MS;
        this.db.run("INSERT OR REPLACE INTO temp.sender_sessions VALUES(?,?,?,?)", [
          id,
          revision,
          digest(token),
          expiresAt,
        ]);
        audit(id);
        return { ...this.details({ ...row, revision }), token, expiresAt };
      })
      .immediate();
  }

  stop(id: string, token: string) {
    this.db.run("DELETE FROM temp.sender_sessions WHERE device_id=? AND token_hash=?", [
      id,
      digest(token),
    ]);
  }

  prune(now: number) {
    for (const table of ["sender_codes", "sender_sessions"]) {
      this.db.run(
        `DELETE FROM temp.${table} WHERE expires_at<=? OR NOT EXISTS
        (SELECT 1 FROM devices d WHERE d.id=${table}.device_id AND d.revision=${table}.revision)`,
        [now],
      );
    }
  }
}
