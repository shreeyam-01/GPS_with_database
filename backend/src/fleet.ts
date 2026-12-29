import type { Database } from "bun:sqlite";
import {
  along,
  type Continuity,
  EXPIRE_MS,
  type Fleet,
  type FleetVehicle,
  FRESH_MS,
  type Line,
  type Mode,
  metres,
  project,
  ROUTE_TOLERANCE_M,
  type Roster,
  type Snapshot,
  type Telemetry,
  type TrackedVehicle,
  type TransitIndex,
  type Vehicle,
} from "@aayo/transit";
import { Problem } from "./errors";
import { digest, issueToken, Pairing } from "./pairing";
import { INVITATION_MS, pruneSuggestions } from "./suggestions";
import { conditions, observe, trafficRetention } from "./traffic";

export { issueToken };
export const RETENTION_MS = 86_400_000;
const COURSE_SPEED_KMPH = 3;
export type VirtualUnit = {
  vehicle: Vehicle;
  deviceId: string;
  token: string;
  untracked?: boolean;
  departAt?: (time: number) => number | undefined;
};
type Assignment = {
  revision: string;
  vehicleId: string | null;
  routeId: string | null;
  assignedAt: number;
} & (
  | { lastFix: null; receivedAt: null }
  | {
      lastFix: number;
      receivedAt: number;
      direction: 1 | -1;
      distance: number;
      offRoute: number;
      lon: number;
      lat: number;
      speed: number;
      heading: number;
    }
);

const assignmentSql = `
  SELECT d.revision,d.vehicle_id AS vehicleId, v.route_id AS routeId, d.assigned_at AS assignedAt,
         f.recorded_at AS lastFix, f.received_at AS receivedAt, f.direction, f.lon, f.lat, f.speed, f.heading,
         f.distance, f.off_route AS offRoute
  FROM devices d LEFT JOIN vehicles v ON v.id=d.vehicle_id
  LEFT JOIN fixes f ON f.device_id=d.id
  WHERE d.id=? AND d.enabled=1 AND (d.token_hash=? OR EXISTS (
    SELECT 1 FROM temp.sender_sessions s WHERE s.device_id=d.id AND s.revision=d.revision
    AND s.token_hash=? AND s.expires_at>?
  ))`;

function continuity(
  row: Assignment,
  line: Line,
  recorded: number,
  speed: number,
): Continuity | undefined {
  if (row.lastFix === null) return;
  const fresh = recorded - row.lastFix <= FRESH_MS;
  if (!fresh && !row.offRoute) return;
  const fastest = Math.max(line.route.speed, row.speed, speed);
  return {
    point: [row.lon, row.lat],
    distance: row.distance,
    direction: row.direction,
    travel: ((recorded - row.lastFix) * fastest) / 3600,
    stopped: speed < COURSE_SPEED_KMPH,
    recovery: row.offRoute
      ? { heading: row.heading, moving: row.speed >= COURSE_SPEED_KMPH, fresh }
      : undefined,
  };
}

const saveSql = `
  INSERT INTO fixes(device_id,recorded_at,received_at,lon,lat,speed,heading,distance,direction,off_route,shape_version)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(device_id) DO UPDATE SET recorded_at=excluded.recorded_at,
    received_at=excluded.received_at, lon=excluded.lon, lat=excluded.lat, speed=excluded.speed,
    heading=excluded.heading, distance=excluded.distance, direction=excluded.direction,
    off_route=excluded.off_route, shape_version=excluded.shape_version`;

type Row = Omit<
  TrackedVehicle,
  "point" | "offRoute" | "simulated" | "departAt" | "suggestionBox"
> & {
  suggestionBox: string | null;
  lon: number;
  lat: number;
  offRoute: number;
  simulated: number;
};
const snapshotSql = `
  SELECT v.id, v.name, v.route_id AS routeId, v.simulated, f.recorded_at AS recordedAt,
          f.lon, f.lat, f.speed, f.heading, f.distance, f.direction, f.off_route AS offRoute, b.id AS suggestionBox
  FROM fixes f JOIN devices d ON d.id=f.device_id JOIN vehicles v ON v.id=d.vehicle_id
  LEFT JOIN suggestion_boxes b ON b.vehicle_id=v.id AND b.public_key IS NOT NULL
  WHERE d.enabled=1 AND f.recorded_at >= ?`;
const allFixes = `${snapshotSql} ORDER BY v.id`;
const changedFixes = `${snapshotSql} AND v.id IN (SELECT value FROM json_each(?)) ORDER BY v.id`;

const deviceSql = `
  SELECT d.id, d.revision, d.vehicle_id AS vehicleId, d.enabled, d.simulated,
         f.recorded_at AS lastFix, f.off_route AS offRoute,
         c.expires_at AS pairingExpiresAt, s.expires_at AS senderExpiresAt
  FROM devices d LEFT JOIN fixes f ON f.device_id=d.id
  LEFT JOIN temp.sender_codes c ON c.device_id=d.id AND c.revision=d.revision AND c.expires_at>?
  LEFT JOIN temp.sender_sessions s ON s.device_id=d.id AND s.revision=d.revision AND s.expires_at>?
  ORDER BY d.id`;

type DeviceRow = {
  id: string;
  revision: string;
  vehicleId: string | null;
  enabled: number;
  simulated: number;
  lastFix: number | null;
  offRoute: number | null;
  pairingExpiresAt: number | null;
  senderExpiresAt: number | null;
};

/** Callers validate the wire format; this layer owns fleet invariants and writes. */
export class FleetStore {
  revision = 0;
  // Only a committed same-route vehicle edit may preserve the order and
  // identity of every previously visible row across a revision change.
  renameRevision = -1;
  // Only the current public frame can consume this set. Track IDs, never
  // coordinates: the enclosing batch may still roll back after an upsert.
  private changes?: { base: WeakRef<Snapshot>; revision: number; ids: Set<string> };
  // Bounded, operator-only diagnostics; never retain a rejected coordinate.
  private readonly discarded = new Map<
    string,
    { revision: string; at: number; reason: "accuracy" | "jump" }
  >();
  readonly pairing: Pairing;
  private readonly shapes = new Map<string, { line: Line; version: string }>();
  private departures = new Map<string, NonNullable<VirtualUnit["departAt"]>>();
  constructor(
    readonly db: Database,
    readonly network: TransitIndex,
  ) {
    this.pairing = new Pairing(db, network);
    for (const [id, line] of network.lines) {
      this.shapes.set(id, {
        line,
        version: Bun.hash(JSON.stringify(line.route.shape)).toString(16),
      });
    }
    // A replacement catalogue may keep a line ID but change its shape or order.
    // Only rematch changed shapes: the last heading alone is unreliable at rest.
    db.transaction(() => {
      const assignments = db
        .query<{ routeId: string; mode: Mode | null }, []>(
          "SELECT DISTINCT route_id AS routeId,mode FROM vehicles WHERE simulated=0",
        )
        .all();
      for (const { routeId, mode } of assignments) {
        const { route } = this.requireLine(routeId).line;
        if (mode === null) {
          db.run("UPDATE vehicles SET mode=? WHERE route_id=? AND simulated=0 AND mode IS NULL", [
            route.mode,
            routeId,
          ]);
        } else if (mode !== route.mode) {
          throw new Error(`Route ${routeId} must keep its ${mode} vehicle type while assigned.`);
        }
      }
      const rows = db
        .query<
          {
            deviceId: string;
            routeId: string;
            lon: number;
            lat: number;
            heading: number;
            speed: number;
            distance: number;
            offRoute: number;
            shape: string;
          },
          []
        >(
          `
        SELECT d.id AS deviceId,v.route_id AS routeId,f.lon,f.lat,f.heading,f.speed,f.distance,
               f.off_route AS offRoute,f.shape_version AS shape FROM fixes f
        JOIN devices d ON d.id=f.device_id JOIN vehicles v ON d.vehicle_id=v.id
        WHERE v.simulated=0`,
        )
        .all();
      const update = db.query(
        "UPDATE fixes SET distance=?,direction=?,off_route=?,shape_version=? WHERE device_id=?",
      );
      for (const row of rows) {
        const { line, version } = this.requireLine(row.routeId);
        if (version === row.shape) {
          // Older servers accepted fixes up to 250 m away. Recheck the
          // stored projection without changing a stopped vehicle's direction.
          const point = along(line, row.distance).point;
          if (!row.offRoute && metres([row.lon, row.lat], point) > ROUTE_TOLERANCE_M)
            db.run("UPDATE fixes SET off_route=1 WHERE device_id=?", [row.deviceId]);
          continue;
        }
        const match = project(line, [row.lon, row.lat], row.heading);
        // The previous direction belongs to the old shape. At rest the
        // receiver's last heading cannot establish a new direction either.
        const paused = row.offRoute || row.speed < COURSE_SPEED_KMPH || match.offRoute;
        update.run(match.distance, match.direction, Number(paused), version, row.deviceId);
      }
    }).immediate();
  }

  private requireLine(routeId: string) {
    const line = this.shapes.get(routeId);
    if (!line) throw new Problem(422, `Unknown route: ${routeId}`);
    return line;
  }

  private assertEditable(kind: "vehicles" | "devices", id: string, creating = false) {
    if (id.toLowerCase().startsWith("demo-")) throw new Problem(403, "Simulator IDs are reserved.");
    const row = this.db
      .query<{ simulated: number; revision: string }, [string]>(
        `SELECT simulated,revision FROM ${kind} WHERE id=?`,
      )
      .get(id);
    if (creating) {
      if (row) throw new Problem(409, "That ID is already registered.");
    } else {
      if (!row) throw new Problem(404, "Record not found.");
      if (row.simulated) throw new Problem(403, "Simulator records are read-only.");
    }
    return row?.revision;
  }

  private checkRevision(kind: "vehicles" | "devices", id: string, expected: string | undefined) {
    const revision = this.assertEditable(kind, id);
    if (!expected) throw new Problem(428, "Include the quoted fleet revision in If-Match.");
    if (expected !== `"${revision}"`)
      throw new Problem(412, "This record changed. Refresh the fleet before editing again.");
  }

  private checkAssignment(vehicleId: string | null, deviceId?: string) {
    if (vehicleId === null) return;
    this.assertEditable("vehicles", vehicleId);
    const current = this.db
      .query<{ id: string }, [string]>("SELECT id FROM devices WHERE vehicle_id=?")
      .get(vehicleId);
    if (current && current.id !== deviceId)
      throw new Problem(409, "Unassign the existing device first.");
  }

  private audit(action: string, subject: string, now: number) {
    this.db.run("INSERT INTO events(at,action,subject) VALUES (?,?,?)", [now, action, subject]);
    this.db.run("DELETE FROM events WHERE id <= (SELECT MAX(id) - 500 FROM events)");
  }

  private change<T>(action: string, subject: string, now: number, fn: () => T) {
    const value = this.db
      .transaction(() => {
        const result = fn();
        this.audit(action, subject, now);
        return result;
      })
      .immediate();
    this.revision++;
    return value;
  }

  setPracticeEnabled(enabled: boolean) {
    this.change(
      enabled ? "GPS worker started" : "GPS worker paused",
      "Local fleet",
      Date.now(),
      () => {
        this.db.run("UPDATE practice_worker SET enabled=? WHERE singleton=1", [Number(enabled)]);
      },
    );
  }

  saveVehicle(vehicle: Vehicle, creating: boolean, now: number, expected?: string) {
    const { id, name, routeId } = vehicle;
    const { mode } = this.requireLine(routeId).line.route;
    const sameRoute = this.change(creating ? "Vehicle added" : "Vehicle updated", id, now, () => {
      if (creating) {
        this.assertEditable("vehicles", id, true);
        this.db.run(
          "INSERT INTO vehicles(id,name,route_id,mode,revision) VALUES(?,?,?,?,lower(hex(randomblob(16))))",
          [id, name, routeId, mode],
        );
      } else {
        this.checkRevision("vehicles", id, expected);
        const current = this.db
          .query<{ mode: Mode; routeId: string }, [string]>(
            "SELECT mode,route_id AS routeId FROM vehicles WHERE id=?",
          )
          .get(id);
        if (current?.mode !== mode)
          throw new Problem(422, "Choose a route for the same vehicle type.");
        if (current.routeId !== routeId) {
          this.db.run(
            "DELETE FROM fixes WHERE device_id=(SELECT id FROM devices WHERE vehicle_id=?)",
            [id],
          );
          this.db.run(
            "UPDATE devices SET assigned_at=?,revision=lower(hex(randomblob(16))) WHERE vehicle_id=?",
            [now, id],
          );
        }
        this.db.run(
          "UPDATE vehicles SET name=?,route_id=?,revision=lower(hex(randomblob(16))) WHERE id=?",
          [name, routeId, id],
        );
        return current.routeId === routeId;
      }
      return false;
    });
    if (sameRoute) this.renameRevision = this.revision;
  }

  removeVehicle(id: string, now: number, expected?: string) {
    this.change("Vehicle deleted", id, now, () => {
      this.checkRevision("vehicles", id, expected);
      this.checkAssignment(id);
      this.db.run("DELETE FROM vehicles WHERE id=?", [id]);
    });
  }

  private insertDevice(id: string, vehicleId: string | null, now: number, token = issueToken()) {
    this.assertEditable("devices", id, true);
    this.checkAssignment(vehicleId);
    this.db.run(
      "INSERT INTO devices(id,token_hash,vehicle_id,assigned_at,revision) VALUES(?,?,?,?,lower(hex(randomblob(16))))",
      [id, digest(token), vehicleId, now],
    );
    return { token };
  }

  addPracticeDevice(id: string, vehicleId: string, token: string, now: number, expected?: string) {
    if (!this.network.simulation) throw new Problem(403, "Practice fleet required.");
    this.change("Simulated GPS added", id, now, () => {
      this.checkRevision("vehicles", vehicleId, expected);
      const total = this.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM devices").get();
      if (!total || total.n >= 2000) throw new Problem(409, "Practice device limit reached.");
      this.insertDevice(id, vehicleId, now, token);
    });
  }

  addDevice(id: string, vehicleId: string | null, now: number) {
    return this.change("Device added", id, now, () => this.insertDevice(id, vehicleId, now));
  }

  addSender(id: string, vehicleId: string, now: number) {
    return this.change("Sender added", id, now, () => {
      this.insertDevice(id, vehicleId, now);
      return this.pairing.issue(id, now);
    });
  }

  pairDevice(id: string, now: number, expected?: string) {
    return this.change("Pairing code issued", id, now, () => {
      this.checkRevision("devices", id, expected);
      return this.pairing.issue(id, now);
    });
  }

  cancelPairing(id: string, code: string, now: number, expected?: string) {
    this.change("Pairing cancelled", id, now, () => {
      this.checkRevision("devices", id, expected);
      this.pairing.cancel(id, code);
    });
  }

  redeem(code: string, now: number) {
    const result = this.pairing.redeem(code, now, (id) => this.audit("Sender paired", id, now));
    this.revision++;
    return result;
  }

  updateDevice(
    id: string,
    vehicleId: string | null,
    enabled: boolean,
    now: number,
    expected?: string,
  ) {
    const message = enabled
      ? vehicleId
        ? `Assigned to ${vehicleId}`
        : "Device unassigned"
      : "Device disabled";
    this.change(message, id, now, () => {
      this.checkRevision("devices", id, expected);
      this.checkAssignment(vehicleId, id);
      const res = this.db.run(
        `UPDATE devices SET vehicle_id=?,enabled=?,assigned_at=?,revision=lower(hex(randomblob(16)))
        WHERE id=? AND (vehicle_id IS NOT ? OR enabled<>?)`,
        [vehicleId, Number(enabled), now, id, vehicleId, Number(enabled)],
      );
      if (res.changes) this.db.run("DELETE FROM fixes WHERE device_id=?", [id]);
    });
  }

  rotate(id: string, now: number, expected?: string) {
    return this.change("Token rotated", id, now, () => {
      this.checkRevision("devices", id, expected);
      const token = issueToken();
      this.db.run(
        "UPDATE devices SET token_hash=?,assigned_at=?,revision=lower(hex(randomblob(16))) WHERE id=?",
        [digest(token), now, id],
      );
      this.db.run("DELETE FROM fixes WHERE device_id=?", [id]);
      return { token };
    });
  }

  removeDevice(id: string, now: number, expected?: string) {
    this.change("Device deleted", id, now, () => {
      this.checkRevision("devices", id, expected);
      this.db.run("DELETE FROM devices WHERE id=?", [id]);
    });
  }

  /** Simulated units receive ephemeral keys at boot. Only HTTP telemetry creates a fix. */
  provision(units: VirtualUnit[]) {
    if (!this.network.demo) throw new Error("Simulator requires demo mode.");
    this.db
      .transaction(() => {
        this.db.run("DELETE FROM devices WHERE simulated=1");
        this.db.run("DELETE FROM vehicles WHERE simulated=1");
        const vehicle = this.db.query(
          "INSERT INTO vehicles(id,name,route_id,mode,simulated,revision) VALUES (?,?,?,?,1,lower(hex(randomblob(16))))",
        );
        const device = this.db.query(
          "INSERT INTO devices(id,token_hash,vehicle_id,assigned_at,simulated) VALUES (?,?,?,0,1)",
        );
        for (const unit of units) {
          const { id, name, routeId } = unit.vehicle;
          const { mode } = this.requireLine(routeId).line.route;
          vehicle.run(id, name, routeId, mode);
          if (!unit.untracked) device.run(unit.deviceId, digest(unit.token), id);
        }
      })
      .immediate();
    this.departures.clear();
    for (const unit of units)
      if (unit.departAt) this.departures.set(unit.vehicle.id, unit.departAt);
    this.revision++;
  }

  ingest(
    fix: Telemetry,
    token: string,
    now: number,
    expected?: string,
    credential: "either" | "hardware" | "paired" = "either",
  ) {
    const {
      deviceId,
      longitude: lon,
      latitude: lat,
      speedKmph: speed,
      headingDegrees: heading,
    } = fix;
    const recorded = Date.parse(fix.recordedAt);
    if (!Number.isFinite(recorded) || recorded < now - 90_000 || recorded > now + 10_000) {
      throw new Problem(
        422,
        "Check the GPS clock. Fixes must be between 90 seconds old and 10 seconds ahead.",
      );
    }
    const hashed = digest(token);
    // Read the current assignment and commit the point under the same write lock.
    return this.db
      .transaction(() => {
        // NULL cannot match a hash. Restrict the credential at the same point
        // as the assignment check, including when a phone just took over.
        const row = this.db
          .query<Assignment, [string, string | null, string | null, number]>(assignmentSql)
          .get(
            deviceId,
            credential === "paired" ? null : hashed,
            credential === "hardware" ? null : hashed,
            now,
          );
        if (!row) throw new Problem(401, "Invalid or disabled device.");
        if (expected !== undefined && expected !== `"${row.revision}"`)
          throw new Problem(409, "The device assignment changed.");
        if (!row.vehicleId || !row.routeId) throw new Problem(409, "Device is not assigned.");
        if (recorded < row.assignedAt || (row.lastFix !== null && recorded < row.lastFix)) {
          throw new Problem(409, "Fix predates the assignment or latest observation.");
        }
        if (recorded === row.lastFix) {
          if (row.lon === lon && row.lat === lat && row.speed === speed && row.heading === heading)
            return "duplicate";
          throw new Problem(409, "Conflicting fix at this time.");
        }
        if (row.receivedAt !== null && now - row.receivedAt < 250)
          throw new Problem(429, "Send at most four fixes per second.");
        const reject = (reason: "accuracy" | "jump") => {
          this.discarded.set(deviceId, { revision: row.revision, at: now, reason });
          throw new Problem(
            422,
            reason === "jump"
              ? "Position changed too far. Wait for the next GPS reading."
              : "Wait for GPS accuracy of 30 m or better.",
            reason,
          );
        };
        if (fix.accuracyM !== undefined && fix.accuracyM > 30) reject("accuracy");
        if (row.lastFix !== null) {
          const elapsed = recorded - row.lastFix;
          // Two 30 m uncertainty circles plus the fastest permitted travel.
          // A retry or spike must never refresh the previous good fix.
          if (metres([row.lon, row.lat], [lon, lat]) > 60 + (elapsed * 140) / 3600) reject("jump");
        }
        const { line, version } = this.requireLine(row.routeId);
        const prior = continuity(row, line, recorded, speed);
        const match = project(line, [lon, lat], heading, prior);
        if (row.lastFix !== null && !this.departures.has(row.vehicleId))
          observe(
            this.db,
            this.network.version,
            line,
            row,
            match,
            recorded,
            recorded - row.lastFix,
          );
        this.db
          .query(saveSql)
          .run(
            deviceId,
            recorded,
            now,
            lon,
            lat,
            speed,
            heading,
            match.distance,
            match.direction,
            Number(match.offRoute),
            version,
          );
        if (this.changes) {
          this.changes.ids.add(row.vehicleId);
          if (this.changes.ids.size > 8192) this.changes = undefined;
        }
        return "accepted";
      })
      .immediate();
  }

  roster(): Roster {
    const rows = this.db
      .query<{ name: string; routeId: string; gps: number }, []>(
        `SELECT v.name, v.route_id AS routeId, d.id IS NOT NULL AS gps
       FROM vehicles v LEFT JOIN devices d ON d.vehicle_id=v.id AND d.enabled=1
       ORDER BY v.route_id,v.name`,
      )
      .all();
    return {
      networkVersion: this.network.version,
      vehicles: rows.map((v) => ({ ...v, gps: !!v.gps })),
    };
  }

  // A busy map rebuilds every second, but normally only one in ten
  // vehicles has reported. Reread those rows from committed SQLite. A
  // missed frame, edit, clock reversal or large batch gets the full query.
  liveSnapshot(now: number, prior?: Snapshot): Snapshot {
    const watch = this.changes;
    const next =
      (watch &&
        prior &&
        watch.base.deref() === prior &&
        watch.revision === this.revision &&
        now >= prior.time &&
        watch.ids.size * 4 <= prior.vehicles.length &&
        this.refresh(now, prior, watch.ids)) ||
      this.snapshot(now);
    this.changes =
      next.vehicles.length >= 1000
        ? { base: new WeakRef(next), revision: this.revision, ids: new Set() }
        : undefined;
    return next;
  }

  stopTracking(base: Snapshot) {
    if (this.changes?.base.deref() === base) this.changes = undefined;
  }

  private refresh(now: number, prior: Snapshot, ids: Set<string>): Snapshot | undefined {
    const cutoff = now - EXPIRE_MS;
    const rows = ids.size
      ? this.db.query<Row, [number, string]>(changedFixes).all(cutoff, JSON.stringify([...ids]))
      : [];
    if (rows.length !== ids.size) return;
    const speeds = conditions(this.db, this.network.version, now);
    const vehicles = prior.vehicles.slice();
    // Both lists have the same SQLite ORDER BY. If a vehicle has just
    // started reporting, the two lists won't align; rebuild the order.
    let j = 0;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (v.id === rows[j]?.id) {
        vehicles[i] = this.publicVehicle(rows[j++], speeds);
        continue;
      }
      if (v.recordedAt < cutoff) return;
      if (v.offRoute || this.departures.has(v.id)) continue;
      const traffic = speeds.get(`${v.routeId}:${v.direction}`);
      if (traffic !== v.traffic) vehicles[i] = { ...v, traffic };
    }
    if (j !== rows.length) return;
    return { time: now, networkVersion: this.network.version, vehicles };
  }

  snapshot(now: number): Snapshot {
    const rows = this.db.query<Row, [number]>(allFixes).all(now - EXPIRE_MS);
    const speeds = rows.some((v) => !v.offRoute && !this.departures.has(v.id))
      ? conditions(this.db, this.network.version, now)
      : undefined;
    return {
      time: now,
      networkVersion: this.network.version,
      vehicles: rows.map((v) => this.publicVehicle(v, speeds)),
    };
  }

  // Keep later additions to the SQL row out of the public response.
  private publicVehicle(v: Row, speeds?: ReturnType<typeof conditions>): TrackedVehicle {
    const schedule = this.departures.get(v.id);
    return {
      id: v.id,
      name: v.name,
      routeId: v.routeId,
      recordedAt: v.recordedAt,
      speed: v.speed,
      heading: v.heading,
      distance: Math.round(v.distance * 1000) / 1000,
      direction: v.direction,
      suggestionBox: v.suggestionBox ?? undefined,
      point: [v.lon, v.lat],
      offRoute: Boolean(v.offRoute),
      simulated: Boolean(v.simulated),
      unscheduled: v.simulated && !schedule ? true : undefined,
      traffic: v.offRoute || schedule ? undefined : speeds?.get(`${v.routeId}:${v.direction}`),
      departAt: v.simulated && v.speed === 0 ? schedule?.(v.recordedAt) : undefined,
    };
  }

  fleet(now: number): Fleet {
    const vehicles = this.db
      .query<FleetVehicle, [number]>(
        `SELECT v.id,v.name,v.route_id AS routeId,v.simulated,v.revision,
         CASE WHEN b.public_key IS NOT NULL THEN 'open' WHEN b.invited_at>? THEN 'pending' END AS suggestions
         FROM vehicles v LEFT JOIN suggestion_boxes b ON b.vehicle_id=v.id ORDER BY v.id`,
      )
      .all(now - INVITATION_MS);
    const devices = this.db.query<DeviceRow, [number, number]>(deviceSql).all(now, now);
    const events = this.db
      .query<Fleet["events"][number], []>(
        "SELECT at,action,subject FROM events ORDER BY id DESC LIMIT 100",
      )
      .all();
    return {
      time: now,
      vehicles: vehicles.map((v) => ({
        ...v,
        simulated: Boolean(v.simulated),
        suggestions: v.suggestions ?? undefined,
      })),
      devices: devices.map((d) => ({
        ...d,
        rejected: this.lastIssue(d, now),
        enabled: Boolean(d.enabled),
        simulated: Boolean(d.simulated),
        offRoute: Boolean(d.offRoute),
        pairingExpiresAt: d.pairingExpiresAt ?? undefined,
        senderExpiresAt: d.senderExpiresAt ?? undefined,
      })),
      events,
    };
  }

  private lastIssue(device: DeviceRow, now: number) {
    const issue = this.discarded.get(device.id);
    if (!issue || issue.revision !== device.revision || now - issue.at > EXPIRE_MS) return;
    return { at: issue.at, reason: issue.reason };
  }

  prune(now: number) {
    for (const [id, issue] of this.discarded)
      if (now - issue.at > EXPIRE_MS) this.discarded.delete(id);
    this.pairing.prune(now);
    pruneSuggestions(this.db, now);
    this.db.run("DELETE FROM traffic WHERE bucket < ?", [now - trafficRetention]);
    this.db.run("DELETE FROM fixes WHERE recorded_at < ?", [now - RETENTION_MS]);
  }
}
