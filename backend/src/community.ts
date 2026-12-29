import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import { Problem } from "./errors";
import { displayText, jsonBody } from "./validation";

const DAY = 86_400_000;
const PAGE = 20;
const CAPACITY = 2000;
const queue = "/api/admin/contributions";
const text = (max: number) =>
  displayText
    .max(max)
    .regex(/[\p{L}\p{N}]/u)
    .transform((s) => s.normalize().replace(/\s+/gu, " "));
const name = text(80);
const detail = text(240);
const proposal = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("route"),
    from: name,
    to: name,
    via: detail.optional(),
    route: name.optional(),
  }),
  z.strictObject({
    kind: z.literal("stop"),
    stop: name,
    location: detail,
    route: name.optional(),
  }),
  z.strictObject({ kind: z.literal("change"), route: name, change: detail }),
  z.strictObject({
    kind: z.literal("frequency"),
    route: name,
    intervalMinutes: z.int().min(1).max(360),
    period: name.optional(),
  }),
]);
const status = z.enum(["pending", "reviewed"]);
const decision = z.strictObject({ expected: status, action: z.enum(["review", "dismiss"]) });
type Row = {
  id: number;
  submittedAt: number;
  decidedAt: number | null;
  proposal: string;
};
const select = `SELECT id,submitted_at AS submittedAt,decided_at AS decidedAt,proposal
  FROM contributions`;
function unpack({ proposal: stored, ...row }: Row) {
  return { ...row, proposal: proposal.parse(JSON.parse(stored)) };
}

function prune(db: Database, now: number) {
  db.run(
    `DELETE FROM contributions WHERE
      (status='pending' AND submitted_at<=?) OR
      (status='reviewed' AND decided_at<=?) OR
      (status='dismissed' AND decided_at<=?)`,
    [now - 90 * DAY, now - 30 * DAY, now - DAY],
  );
}

/** Register after protectAdmin so the entire review and export surface is operator-only. */
export function communityRoutes(app: Hono, db: Database, origin: string, clock: () => number) {
  const origins = new Set([origin]);
  if (origin.startsWith("http://127.0.0.1:")) origins.add(origin.replace("127.0.0.1", "localhost"));

  // Bound parsing work even for malformed/duplicate posts. No IP, account or device tracking.
  const attempts: number[] = [];
  app.post("/api/contributions", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!origins.has(c.req.header("Origin") ?? ""))
      throw new Problem(403, "Open the app at the configured origin.");
    const start = clock();
    while (attempts.length && attempts[0] <= start - 60_000) attempts.shift();
    if (attempts.length >= 60) throw new Problem(429, "Try again in a minute.");
    attempts.push(start);
    const data = await jsonBody(c, proposal);
    const value = JSON.stringify(data);
    // Strict schemas give every field a stable order, including optional fields.
    const fingerprint = createHash("sha256").update(value.toLowerCase()).digest("hex");
    const now = clock();
    db.transaction(() => {
      prune(db, now);
      if (db.query("SELECT 1 FROM contributions WHERE fingerprint=?").get(fingerprint)) return;
      if (
        db
          .query("SELECT 1 FROM contributions WHERE submitted_at>? LIMIT 1 OFFSET 19")
          .get(now - 60_000) ||
        db
          .query("SELECT 1 FROM contributions WHERE submitted_at>? LIMIT 1 OFFSET 199")
          .get(now - DAY) ||
        db.query("SELECT 1 FROM contributions LIMIT 1 OFFSET ?").get(CAPACITY - 1)
      )
        throw new Problem(429, "Contribution limit reached. Try again later.");
      db.run("INSERT INTO contributions(submitted_at,fingerprint,proposal) VALUES(?,?,?)", [
        now,
        fingerprint,
        value,
      ]);
    }).immediate();
    // An anonymous retry gets the same receipt, even after an operator decision.
    return c.json({ received: true }, 202);
  });

  app.get(queue, (c) => {
    const state = status.safeParse(c.req.query("status") ?? "pending");
    const after = Number(c.req.query("after") ?? 0);
    if (!state.success || !Number.isSafeInteger(after) || after < 0)
      throw new Problem(400, "Invalid queue or cursor.");
    prune(db, clock());
    const rows = db
      .query<Row, [string, number]>(
        `${select} WHERE status=? AND id>? ORDER BY id LIMIT ${PAGE + 1}`,
      )
      .all(state.data, after);
    return c.json({
      items: rows.slice(0, PAGE).map(unpack),
      next: rows.length > PAGE ? rows[PAGE - 1].id : null,
    });
  });

  app.post(`${queue}/:id`, async (c) => {
    const { action, expected } = await jsonBody(c, decision);
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id <= 0 || (action === "review" && expected !== "pending"))
      throw new Problem(422, "Invalid review decision.");
    const now = clock();
    prune(db, now);
    const result = db
      .query(
        `UPDATE contributions SET status=?,decided_at=?,
         proposal=CASE WHEN ?='dismiss' THEN NULL ELSE proposal END
         WHERE id=? AND status=?`,
      )
      .run(action === "review" ? "reviewed" : "dismissed", now, action, id, expected);
    if (!result.changes) throw new Problem(409, "Contribution changed. Refresh the queue.");
    return c.json({ ok: true });
  });

  app.get(`${queue}/export`, (c) => {
    const now = clock();
    prune(db, now);
    const rows = db.query<Row, []>(`${select} WHERE status='reviewed' ORDER BY id`).all();
    c.header("Content-Disposition", 'attachment; filename="aayo-reviewed.json"');
    return c.json({ version: 1, exportedAt: now, reviewed: rows.map(unpack) });
  });
}
