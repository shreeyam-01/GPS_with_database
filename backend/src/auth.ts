import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { Settings } from "./config";
import { Problem } from "./errors";
import { issueToken } from "./fleet";
import { jsonBody } from "./validation";

const SESSION_SECONDS = 8 * 3600;
const login = z.strictObject({ password: z.string().max(256) });

/** One operator account. Sessions expire on restart and never enter browser storage. */
export function protectAdmin(app: Hono, settings: Settings, clock: () => number) {
  const secure = settings.origin.startsWith("https:");
  const cookie = secure ? "__Host-aayo" : "aayo";
  const options = { httpOnly: true, sameSite: "Strict", secure, path: "/" } as const;
  const sessions = new Map<string, number>();
  const demoLogin = settings.demo && !settings.passwordHash;
  const attempts: number[] = [];
  let verifying = 0;
  const allowedOrigins = new Set([settings.origin]);
  if (settings.origin.startsWith("http://127.0.0.1:")) {
    allowedOrigins.add(settings.origin.replace("127.0.0.1", "localhost"));
  }

  function valid(c: Context) {
    const id = getCookie(c, cookie);
    return !!id && (sessions.get(id) ?? 0) > clock();
  }

  app.use("/api/admin/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (c.req.method !== "GET" && !allowedOrigins.has(c.req.header("Origin") ?? "")) {
      throw new Problem(403, "Open the operator portal at the configured app origin.");
    }
    await next();
  });
  app.get("/api/admin/session", (c) => c.json({ authenticated: valid(c), demoLogin }));
  app.post("/api/admin/session", async (c) => {
    const { password } = await jsonBody(c, login);
    const now = clock();
    // Bound slow hash work for this single-operator service even behind a proxy.
    while (attempts.length && attempts[0] <= now - 60_000) attempts.shift();
    if (attempts.length >= 12 || verifying >= 2)
      throw new Problem(429, "Too many attempts. Try again in a minute.");
    attempts.push(now);
    verifying++;
    try {
      if (
        !demoLogin &&
        (!settings.passwordHash || !(await Bun.password.verify(password, settings.passwordHash)))
      ) {
        throw new Problem(401, "Incorrect operator password.");
      }
    } finally {
      verifying--;
    }
    for (const [key, expiry] of sessions) if (expiry <= now) sessions.delete(key);
    const previous = getCookie(c, cookie);
    if (previous) sessions.delete(previous);
    if (sessions.size >= 32) sessions.delete(sessions.keys().next().value ?? "");
    const id = issueToken();
    sessions.set(id, now + SESSION_SECONDS * 1000);
    setCookie(c, cookie, id, { ...options, maxAge: SESSION_SECONDS });
    return c.json({ authenticated: true, demoLogin });
  });
  app.delete("/api/admin/session", (c) => {
    const id = getCookie(c, cookie);
    if (id) sessions.delete(id);
    deleteCookie(c, cookie, options);
    return c.json({ authenticated: false, demoLogin });
  });
  app.use("/api/admin/*", async (c, next) => {
    if (!valid(c)) throw new Problem(401, "Sign in to manage the fleet.");
    await next();
  });
}
