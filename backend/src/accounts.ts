import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { type Account, MAX_SAVED, type Preferences, type TransitIndex } from "@aayo/transit";
import { z } from "zod";
import { Problem } from "./errors";

export const accountLanguage = z.enum(["en", "ne"]);

const defaults: Preferences = {
  saved: [],
  recent: [],
  language: "en",
  homeStop: null,
  mode: "all",
};

const unique = (items: string[]) => [...new Set(items)];
const mode = z.enum(["all", "bus", "micro", "tempo", "minibus"]);
// Old catalogues can have different IDs and account limits. Check the stored
// shape first; normalize against today's catalogue only after parsing it.
const stored = z.object({
  saved: z.array(z.string()),
  recent: z.array(z.string()),
  language: accountLanguage,
  homeStop: z.string().nullable(),
  mode,
});

function catalogue(network: TransitIndex) {
  const hasStop = (id: string) => network.stops.has(id);
  const hasKey = (value: string) =>
    (value.startsWith("line:") && network.lines.has(value.slice(5))) ||
    (value.startsWith("stop:") && hasStop(value.slice(5)));
  const hasMode = (mode: Preferences["mode"]) =>
    mode === "all" || network.routes.some((route) => route.mode === mode);
  const stop = z.string().refine(hasStop);
  const input = z.strictObject({
    saved: z.array(z.string().refine(hasKey)).max(MAX_SAVED).transform(unique),
    recent: z.array(stop).max(8).transform(unique),
    language: accountLanguage,
    homeStop: stop.nullable(),
    mode: mode.refine(hasMode),
  });
  function normalize(p: Preferences): Preferences {
    return {
      saved: unique(p.saved.filter(hasKey)).slice(0, MAX_SAVED),
      recent: unique(p.recent.filter(hasStop)).slice(0, 8),
      language: p.language,
      homeStop: p.homeStop && hasStop(p.homeStop) ? p.homeStop : null,
      mode: hasMode(p.mode) ? p.mode : "all",
    };
  }
  return { input, normalize };
}

type Credentials = { id: number; password_hash: string | null };

const hash = (text: string) => createHash("sha256").update(text).digest("base64url");
// Distinguish a stale edit from a different account, even if a username is reused.
const owner = (id: number) => `${hash(`account:${id}`)}.`;
const revision = (id: number, p: Preferences) => owner(id) + hash(JSON.stringify(p));

export function accounts(db: Database, network: TransitIndex) {
  const { input, normalize } = catalogue(network);
  const credentials = db.query<Credentials, [string]>(
    "SELECT id, password_hash FROM accounts WHERE username=?",
  );
  const profile = db.query<{ username: string; preferences: string | null }, [number]>(
    "SELECT username, preferences FROM accounts WHERE id=?",
  );
  function get(id: number): Account | null {
    const row = profile.get(id);
    if (!row) return null;
    const preferences = row.preferences
      ? normalize(stored.parse(JSON.parse(row.preferences)))
      : defaults;
    return {
      username: row.username,
      role: row.username === "admin" ? "admin" : "user",
      preferences,
      preferenceRevision: revision(id, preferences),
    };
  }
  const save = db.transaction((id: number, expected: string, preferences: Preferences) => {
    const current = get(id);
    if (!current) throw new Problem(401, "Sign in to continue.");
    if (!expected.startsWith(owner(id)))
      throw new Problem(409, "The signed-in account changed. Refresh before saving.");
    if (expected !== current.preferenceRevision) return { stale: true, current } as const;
    db.query("UPDATE accounts SET preferences=? WHERE id=?").run(JSON.stringify(preferences), id);
    return { stale: false, revision: revision(id, preferences) } as const;
  });
  return {
    input,
    find: (username: string) => credentials.get(username),
    get,
    save: save.immediate,
    create(username: string, hash: string, language: Preferences["language"] = defaults.language) {
      const row = db
        .query<{ id: number }, [string, string, string]>(
          `INSERT INTO accounts(username, password_hash, preferences) VALUES (?, ?, ?)
           ON CONFLICT(username) DO NOTHING RETURNING id`,
        )
        .get(username, hash, JSON.stringify({ ...defaults, language }));
      if (!row) throw new Problem(409, "Username unavailable.");
      return row.id;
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
