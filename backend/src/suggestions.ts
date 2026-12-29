import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import type {
  SuggestionBox,
  SuggestionInvitation,
  SuggestionKey,
  SuggestionManager,
  SuggestionNote,
  SuggestionPage,
} from "@aayo/transit";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { Problem } from "./errors";
import type { FleetStore } from "./fleet";
import { displayText, identifier, jsonBody, vehicleInput } from "./validation";

const DAY = 86_400_000;
export const INVITATION_MS = 2 * DAY;
export const NOTE_MS = 30 * DAY;
const PAGE = 20;
const invite = z.strictObject({
  username: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$/),
  office: displayText
    .min(2)
    .max(60)
    .regex(/[\p{L}\p{N}]/u)
    .nullable(),
});
const key = z.strictObject({
  kty: z.literal("RSA"),
  n: z.string().regex(/^[A-Za-z0-9_-]{512}$/),
  e: z.literal("AQAB"),
});
const acceptance = z.strictObject({ publicKey: key, vehicle: vehicleInput });
const submission = z.strictObject({
  vehicle: vehicleInput,
  envelope: z.string().max(3200),
});
const header = z.strictObject({
  alg: z.literal("RSA-OAEP-256"),
  enc: z.literal("A256GCM"),
  kid: z.uuidv4(),
  jti: z.uuidv4(),
  vid: identifier,
  rid: identifier,
});
const changed = () =>
  new Problem(409, "The vehicle or recipient changed. Check the vehicle again.");
const missing = () => new Problem(404, "Suggestion box unavailable.");

// Validate the wire format and routing metadata only. The service never has
// the private key. Authentication and text validation happen on the reader.
function routing(envelope: string) {
  try {
    const parts = envelope.split(".");
    if (
      parts.length === 5 &&
      parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part)) &&
      parts[0].length <= 360 &&
      parts[1].length === 512 &&
      parts[2].length === 16 &&
      parts[3].length === 2000 &&
      parts[4].length === 22
    ) {
      const result = header.safeParse(JSON.parse(Buffer.from(parts[0], "base64url").toString()));
      if (result.success) return result.data;
    }
  } catch {
    // Do not echo request fragments in errors or logs.
  }
  throw new Problem(422, "Invalid encrypted suggestion.");
}

async function verifyKey(publicKey: SuggestionKey) {
  try {
    const imported = await crypto.subtle.importKey(
      "jwk",
      publicKey,
      { name: "RSA-OAEP", hash: "SHA-256" },
      false,
      ["encrypt"],
    );
    if ((imported.algorithm as RsaKeyAlgorithm).modulusLength === 3072) return;
  } catch {
    // Return the same non-sensitive response for malformed or unsupported keys.
  }
  throw new Problem(422, "Invalid recipient key.");
}

type Link = {
  id: string;
  office: string | null;
  vehicleId: string;
  name: string;
  routeId: string;
  invitedAt: number;
  publicKey: string | null;
};
const links = `SELECT b.id,b.office,v.id AS vehicleId,v.name,v.route_id AS routeId,
  b.invited_at AS invitedAt,b.public_key AS publicKey
  FROM suggestion_boxes b JOIN vehicles v ON b.vehicle_id=v.id`;
const available = "(b.public_key IS NOT NULL OR b.invited_at>?)";

function details(row: Link) {
  return {
    id: row.id,
    office: row.office,
    vehicle: { id: row.vehicleId, name: row.name, routeId: row.routeId },
  };
}
function invitation(row: Link): SuggestionInvitation {
  return { ...details(row), expiresAt: row.publicKey ? null : row.invitedAt + INVITATION_MS };
}
function management(db: Database, vehicle: string, now: number): SuggestionManager | null {
  const row = db
    .query<Link & { username: string }, [string, number]>(
      `SELECT l.*,a.username FROM (${links} WHERE v.id=? AND ${available}) l
     JOIN suggestion_boxes b ON b.id=l.id JOIN accounts a ON a.id=b.owner_id`,
    )
    .get(vehicle, now - INVITATION_MS);
  return row ? { ...invitation(row), username: row.username } : null;
}

export function pruneSuggestions(db: Database, now: number) {
  db.run("DELETE FROM suggestion_boxes WHERE public_key IS NULL AND invited_at<=?", [
    now - INVITATION_MS,
  ]);
  db.run("DELETE FROM suggestions WHERE sent_at<=?", [now - NOTE_MS]);
  db.run("DELETE FROM suggestions WHERE envelope IS NULL AND sent_at<=?", [now - DAY]);
}

/** Every operation after a recipient change must address the new box explicitly. */
export function suggestionRoutes(
  app: Hono,
  store: FleetStore,
  clock: () => number,
  required: (c: Context) => { id: number },
) {
  const { db } = store;
  const manage = "/api/admin/vehicles/:id/suggestions";
  app.get(manage, (c) => c.json({ link: management(db, c.req.param("id"), clock()) }));
  app.post(manage, async (c) => {
    const vehicle = c.req.param("id");
    const { username, office } = await jsonBody(c, invite);
    const now = clock();
    const link = db
      .transaction(() => {
        const row = db
          .query<{ revision: string }, [string]>("SELECT revision FROM vehicles WHERE id=?")
          .get(vehicle);
        if (!row || c.req.header("If-Match") !== `"${row.revision}"`)
          throw new Problem(412, "Refresh the vehicle before inviting a recipient.");
        const owner = db
          .query<{ id: number }, [string]>(
            "SELECT id FROM accounts WHERE username=? AND password_hash IS NOT NULL",
          )
          .get(username);
        if (!owner) throw new Problem(422, "Use an existing, non-operator account.");
        db.run(
          "DELETE FROM suggestion_boxes WHERE vehicle_id=? AND public_key IS NULL AND invited_at<=?",
          [vehicle, now - INVITATION_MS],
        );
        if (management(db, vehicle, now))
          throw new Problem(409, "Disconnect the current recipient first.");
        db.run(
          `INSERT INTO suggestion_boxes(id,vehicle_id,owner_id,office,invited_at) VALUES(?,?,?,?,?)`,
          [randomUUID(), vehicle, owner.id, office, now],
        );
        return management(db, vehicle, now);
      })
      .immediate();
    return c.json({ link }, 201);
  });
  app.delete(manage, (c) => {
    const vehicle = c.req.param("id");
    const current = management(db, vehicle, clock());
    if (!current || c.req.header("If-Match") !== `"${current.id}"`)
      throw new Problem(412, "Check the current recipient before disconnecting.");
    db.run("DELETE FROM suggestion_boxes WHERE id=?", [current.id]);
    store.revision++;
    return c.json({ ok: true });
  });

  app.get("/api/inbox/links", (c) => {
    const rows = db
      .query<Link, [number, number]>(
        `${links} WHERE b.owner_id=? AND ${available} ORDER BY b.public_key IS NOT NULL,v.name,v.id`,
      )
      .all(required(c).id, clock() - INVITATION_MS);
    return c.json(rows.map(invitation));
  });
  app.post("/api/inbox/links/:id", async (c) => {
    const { vehicle, publicKey } = await jsonBody(c, acceptance);
    await verifyKey(publicKey);
    const result = db
      .query(
        `UPDATE suggestion_boxes SET public_key=?
      WHERE id=? AND owner_id=? AND public_key IS NULL AND invited_at>?
        AND vehicle_id=? AND EXISTS(SELECT 1 FROM vehicles WHERE id=vehicle_id AND name=? AND route_id=?)`,
      )
      .run(
        JSON.stringify(publicKey),
        c.req.param("id"),
        required(c).id,
        clock() - INVITATION_MS,
        vehicle.id,
        vehicle.name,
        vehicle.routeId,
      );
    if (!result.changes) throw changed();
    store.revision++;
    return c.json({ ok: true });
  });
  app.delete("/api/inbox/links/:id", (c) => {
    const result = db
      .query("DELETE FROM suggestion_boxes WHERE id=? AND owner_id=?")
      .run(c.req.param("id"), required(c).id);
    if (!result.changes) throw missing();
    store.revision++;
    return c.json({ ok: true });
  });
  app.get("/api/inbox/notes", (c) => {
    const owner = required(c).id;
    const before = c.req.query("before");
    const cursor =
      before === undefined
        ? undefined
        : db
            .query<{ sent: number; id: string }, [string, number]>(
              "SELECT sent_at AS sent,id FROM suggestions WHERE id=? AND owner_id=?",
            )
            .get(before, owner);
    if (before !== undefined && !cursor) throw new Problem(409, "Refresh the inbox.");
    const notes = db
      .query<SuggestionNote, [number, number, number, string]>(
        `SELECT id,box_id AS boxId,vehicle_id AS vehicleId,route_id AS routeId,
        date(sent_at/1000,'unixepoch','+345 minutes') AS day,envelope FROM suggestions
        WHERE owner_id=? AND sent_at>? AND envelope IS NOT NULL AND (sent_at,id)<(?,?)
        ORDER BY sent_at DESC,id DESC LIMIT ${PAGE + 1}`,
      )
      .all(owner, clock() - NOTE_MS, cursor?.sent ?? Number.MAX_SAFE_INTEGER, cursor?.id ?? "");
    const next = notes.length > PAGE ? notes[PAGE - 1].id : null;
    return c.json({ notes: notes.slice(0, PAGE), next } satisfies SuggestionPage);
  });
  app.delete("/api/inbox/notes/:id", (c) => {
    // Leave a short-lived receipt for retries and rate limits, without the encrypted text.
    const result = db
      .query(
        "UPDATE suggestions SET envelope=NULL WHERE id=? AND owner_id=? AND envelope IS NOT NULL",
      )
      .run(c.req.param("id"), required(c).id);
    if (!result.changes) throw new Problem(404, "Suggestion unavailable.");
    return c.json({ ok: true });
  });

  app.get("/api/suggestions/:id", (c) => {
    const row = db
      .query<Link, [string]>(`${links} WHERE v.id=? AND b.public_key IS NOT NULL`)
      .get(c.req.param("id"));
    if (!row?.publicKey) throw missing();
    return c.json({
      ...details(row),
      publicKey: key.parse(JSON.parse(row.publicKey)),
    } satisfies SuggestionBox);
  });
  app.post("/api/suggestions/:id", async (c) => {
    const { vehicle, envelope } = await jsonBody(c, submission);
    const { vid, rid, kid, jti } = routing(envelope);
    if (vid !== vehicle.id || vid !== c.req.param("id") || rid !== vehicle.routeId) throw changed();
    const now = clock();
    db.transaction(() => {
      const row = db
        .query<{ owner: number }, [string, string, string, string]>(
          `SELECT b.owner_id AS owner FROM suggestion_boxes b JOIN vehicles v ON v.id=b.vehicle_id
         WHERE b.id=? AND b.public_key IS NOT NULL AND v.id=? AND v.name=? AND v.route_id=?`,
        )
        .get(kid, vid, vehicle.name, rid);
      if (!row) throw changed();
      const prior = db
        .query<{ box: string; envelope: string | null }, [string]>(
          "SELECT box_id AS box,envelope FROM suggestions WHERE id=?",
        )
        .get(jti);
      if (prior) {
        if (prior.box === kid && (prior.envelope === envelope || !prior.envelope)) return;
        throw new Problem(409, "Check the suggestion before trying again.");
      }
      const recent = now - 60_000;
      if (
        db
          .query("SELECT 1 FROM suggestions WHERE box_id=? AND sent_at>? LIMIT 1 OFFSET 4")
          .get(kid, recent) ||
        db
          .query("SELECT 1 FROM suggestions WHERE box_id=? AND sent_at>? LIMIT 1 OFFSET 99")
          .get(kid, now - DAY) ||
        db.query("SELECT 1 FROM suggestions WHERE sent_at>? LIMIT 1 OFFSET 149").get(recent)
      )
        throw new Problem(429, "Suggestion limit reached. Try again later.");
      db.run(
        `INSERT INTO suggestions(id,owner_id,box_id,vehicle_id,route_id,sent_at,envelope)
         VALUES(?,?,?,?,?,?,?)`,
        [jti, row.owner, kid, vid, rid, now, envelope],
      );
    }).immediate();
    return c.json({ ok: true }, 202);
  });
}
