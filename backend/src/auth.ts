import type { Session } from "@aayo/transit";
import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { accountLanguage, accounts } from "./accounts";
import type { Settings } from "./config";
import { Problem } from "./errors";
import { type FleetStore, issueToken } from "./fleet";
import { jsonBody } from "./validation";

const SESSION_SECONDS = 8 * 3600;
const username = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$/);
const password = z.string().min(12).max(128);
const login = z.strictObject({ username, password: z.string().max(256) });
const registration = z.strictObject({ username, password, language: accountLanguage.optional() });
const changePassword = z.strictObject({ currentPassword: password, newPassword: password });
const deletion = z.strictObject({ password });
const unauthorized = () => new Problem(401, "Sign in to continue.");
const incorrect = () => new Problem(401, "Incorrect username or password.");

export function protectAdmin(
  app: Hono,
  settings: Settings,
  clock: () => number,
  store: FleetStore,
) {
  const users = accounts(store.db, store.network);
  const secure = settings.origin.startsWith("https:");
  const cookie = secure ? "__Host-aayo" : "aayo";
  const options = { httpOnly: true, sameSite: "Strict", secure, path: "/" } as const;
  const sessions = new Map<string, { id: number; expiry: number }>();
  const demoLogin = settings.demo && !settings.passwordHash;
  const anonymous: Session = { authenticated: false, demoLogin, user: null };
  const allowedOrigins = new Set([settings.origin]);
  if (settings.origin.startsWith("http://127.0.0.1:")) {
    allowedOrigins.add(settings.origin.replace("127.0.0.1", "localhost"));
  }

  // Bound Argon2 work without trusting proxy-supplied client addresses.
  const attempts: { at: number; name: string }[] = [];
  let active = 0;
  async function limited<T>(username: string, work: () => Promise<T>) {
    const now = clock();
    const name = username.toLowerCase();
    while (attempts.length && attempts[0].at <= now - 60_000) attempts.shift();
    if (
      active >= 2 ||
      attempts.length >= 60 ||
      attempts.filter((a) => a.name === name).length >= 12
    )
      throw new Problem(429, "Too many attempts. Try again in a minute.");
    attempts.push({ at: now, name });
    active++;
    try {
      return await work();
    } finally {
      active--;
    }
  }

  function current(c: Context) {
    const key = getCookie(c, cookie);
    const session = key && sessions.get(key);
    if (!session || session.expiry <= clock()) return null;
    const user = users.get(session.id);
    return user && { id: session.id, user };
  }

  function required(c: Context) {
    const identity = current(c);
    if (!identity) throw unauthorized();
    return identity;
  }

  function forget(c: Context) {
    const key = getCookie(c, cookie);
    if (key) sessions.delete(key);
  }

  function issue(c: Context, id: number) {
    const user = users.get(id);
    if (!user) throw unauthorized();
    forget(c);
    const now = clock();
    for (const [key, s] of sessions) if (s.expiry <= now) sessions.delete(key);
    if (sessions.size >= 4096) sessions.delete(sessions.keys().next().value ?? "");
    const key = issueToken();
    sessions.set(key, { id, expiry: now + SESSION_SECONDS * 1000 });
    setCookie(c, cookie, key, { ...options, maxAge: SESSION_SECONDS });
    return c.json({ authenticated: true, demoLogin, user } satisfies Session);
  }

  for (const path of [
    "admin/*",
    "sender/*",
    "suggestions/*",
    "inbox/*",
    "session",
    "register",
    "preferences",
    "password",
    "account",
  ]) {
    app.use(`/api/${path}`, async (c: Context, next) => {
      c.header("Cache-Control", "no-store");
      if (path === "admin/*" && required(c).user.role !== "admin")
        throw new Problem(403, "Operator access required.");
      if (path === "inbox/*") {
        const { user } = required(c);
        if (user.role !== "user") throw new Problem(403, "Use a separate recipient account.");
        // A different tab may have changed the account behind an open inbox.
        const expected = c.req.header("X-Aayo-User");
        if (expected !== undefined && expected !== user.username)
          throw new Problem(403, "Refresh the inbox for the current account.");
      }
      if ((path === "password" || path === "account") && required(c).user.role !== "user")
        throw new Problem(403, "Operator credentials are managed externally.");
      if (path === "preferences") required(c);
      if (
        !["GET", "HEAD"].includes(c.req.method) &&
        !allowedOrigins.has(c.req.header("Origin") ?? "")
      ) {
        throw new Problem(403, "Open the app at the configured origin.");
      }
      await next();
    });
  }

  app.get("/api/session", (c) => {
    const identity = current(c);
    return c.json(identity ? { authenticated: true, demoLogin, user: identity.user } : anonymous);
  });
  app.delete("/api/session", (c) => {
    forget(c);
    deleteCookie(c, cookie, options);
    return c.json(anonymous);
  });
  app.post("/api/register", async (c) => {
    const input = await jsonBody(c, registration);
    return limited(input.username, async () => {
      if (users.find(input.username)) throw new Problem(409, "Username unavailable.");
      const hash = await Bun.password.hash(input.password, "argon2id");
      return issue(c, users.create(input.username, hash, input.language));
    });
  });
  app.post("/api/session", async (c) => {
    const input = await jsonBody(c, login);
    return limited(input.username, async () => {
      const row = users.find(input.username);
      if (!row) throw incorrect();
      if (row.password_hash === null && demoLogin) {
        if (input.password !== "") throw incorrect();
      } else {
        const hash = row.password_hash ?? settings.passwordHash;
        if (!hash || !input.password || !(await Bun.password.verify(input.password, hash)))
          throw incorrect();
        const latest = users.find(input.username);
        if (latest?.id !== row.id || latest.password_hash !== row.password_hash) throw incorrect();
      }
      return issue(c, row.id);
    });
  });
  app.put("/api/preferences", async (c) => {
    const input = await jsonBody(c, users.input);
    const { id, user } = required(c);
    const expected = c.req.header("X-Aayo-User");
    if (expected !== undefined && expected.toLowerCase() !== user.username.toLowerCase())
      throw new Problem(409, "The signed-in account changed. Refresh before saving.");
    const header = "X-Aayo-Preference-Revision";
    const revision = c.req.header(header);
    if (!revision) throw new Problem(400, `Send ${header} from the current session.`);
    const result = users.save(id, revision, input);
    if (result.stale)
      return c.json(
        { message: "Preferences changed. Refresh before saving.", current: result.current },
        409,
      );
    c.header(header, result.revision);
    return c.json(input);
  });

  async function updateRider(c: Context, secret: string, nextPassword: string | null) {
    const { id, user } = required(c);
    return limited(user.username, async () => {
      const row = users.find(user.username);
      if (
        !row?.password_hash ||
        row.id !== id ||
        !(await Bun.password.verify(secret, row.password_hash))
      )
        throw incorrect();
      const replacement =
        nextPassword === null ? null : await Bun.password.hash(nextPassword, "argon2id");
      if (required(c).id !== id) throw unauthorized();
      const changed = replacement
        ? users.change(id, row.password_hash, replacement)
        : users.remove(id, row.password_hash);
      if (!changed) throw unauthorized();
      for (const [key, session] of sessions) if (session.id === id) sessions.delete(key);
      if (replacement) return issue(c, id);
      // Cascading deletion also removes active suggestion links from the public fleet.
      store.revision++;
      deleteCookie(c, cookie, options);
      return c.json(anonymous);
    });
  }
  app.put("/api/password", async (c) => {
    const input = await jsonBody(c, changePassword);
    return updateRider(c, input.currentPassword, input.newPassword);
  });
  app.delete("/api/account", async (c) => {
    const input = await jsonBody(c, deletion);
    return updateRider(c, input.password, null);
  });
  return required;
}
