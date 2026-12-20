import type { Database } from "bun:sqlite";
import type { Account, Preferences, TransitIndex } from "@aayo/transit";
import { z } from "zod";
import { Problem } from "./errors";

const defaults: Preferences = {
  saved: [],
  recent: [],
  language: "en",
  homeStop: null,
  mode: "all",
};

const unique = (items: string[]) => [...new Set(items)];

export function preferenceInput(network: TransitIndex) {
  const stop = z.string().refine((id) => network.stops.has(id));
  const key = z
    .string()
    .refine(
      (value) =>
        (value.startsWith("line:") && network.lines.has(value.slice(5))) ||
        (value.startsWith("stop:") && network.stops.has(value.slice(5))),
    );
  return z.strictObject({
    saved: z.array(key).max(128).transform(unique),
    recent: z.array(stop).max(8).transform(unique),
    language: z.enum(["en", "ne"]),
    homeStop: stop.nullable(),
    mode: z.enum(["all", "bus", "micro", "tempo", "minibus"]),
  });
}

type Credentials = { id: number; password_hash: string | null };

export function accounts(db: Database) {
  const credentials = db.query<Credentials, [string]>(
    "SELECT id, password_hash FROM accounts WHERE username=?",
  );
  const profile = db.query<{ username: string; preferences: string | null }, [number]>(
    "SELECT username, preferences FROM accounts WHERE id=?",
  );
  return {
    find: (username: string) => credentials.get(username),
    get(id: number): Account | null {
      const row = profile.get(id);
      if (!row) return null;
      return {
        username: row.username,
        role: row.username === "admin" ? "admin" : "user",
        preferences: row.preferences ? JSON.parse(row.preferences) : defaults,
      };
    },
    create(username: string, hash: string) {
      const row = db
        .query<{ id: number }, [string, string]>(
          `INSERT INTO accounts(username, password_hash) VALUES (?, ?)
         ON CONFLICT(username) DO NOTHING RETURNING id`,
        )
        .get(username, hash);
      if (!row) throw new Problem(409, "Username unavailable.");
      return row.id;
    },
    save(id: number, preferences: Preferences) {
      return db
        .query("UPDATE accounts SET preferences=? WHERE id=?")
        .run(JSON.stringify(preferences), id).changes;
    },
    // Compare the hash verified before the await, so concurrent updates cannot
    // overwrite new credentials or delete a replacement account.
    change(id: number, hash: string, replacement: string) {
      return db
        .query("UPDATE accounts SET password_hash=? WHERE id=? AND password_hash=?")
        .run(replacement, id, hash).changes;
    },
    remove(id: number, hash: string) {
      return db.query("DELETE FROM accounts WHERE id=? AND password_hash=?").run(id, hash).changes;
    },
  };
}
