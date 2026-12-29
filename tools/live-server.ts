import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Network, Session } from "../packages/transit/src/types";

const executable = resolve(process.platform === "win32" ? "dist/aayo.exe" : "dist/aayo");
const web = resolve("frontend/dist");
const host = "127.0.0.1";
export const operator = { username: "admin", password: randomBytes(32).toString("base64url") };

class Failure extends Error {}
export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Failure(message);
}

let interrupted = false;

/** Keep each check private, including on Ctrl+C. Never print raw exceptions,
 * request bodies, headers, database contents or child output. */
export function isolated(
  name: string,
  task: (dir: string, enabled: boolean) => Promise<void>,
  option?: string,
) {
  return withDirectory(name, async (dir) => {
    const enabled = option !== undefined && Bun.argv.length === 3 && Bun.argv[2] === option;
    check(
      Bun.argv.length === 2 || enabled,
      `${name} ${option ? `accepts only ${option}` : "takes no arguments"}. It runs only on loopback.`,
    );
    await task(dir, enabled);
  });
}

export async function withDirectory(name: string, task: (dir: string) => Promise<void>) {
  const parent = resolve(".artifacts", name, new Date().toISOString().slice(0, 10));
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "run-"));
  const stop = () => {
    interrupted = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    await task(dir);
    check(!interrupted, "Interrupted.");
  } catch (error) {
    console.error(
      interrupted
        ? "Interrupted."
        : error instanceof Failure
          ? error.message
          : `${name} failed. Check the server and frontend builds.`,
    );
    process.exitCode = 1;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    rmSync(dir, { recursive: true, force: true });
  }
}

type GpsPorts = { json: number; rpc?: number; origin?: string };

export async function launch(
  dir: string,
  mode: "live" | "no-password" | "demo",
  gps?: GpsPorts,
  directCA?: string,
) {
  check(!interrupted, "Interrupted.");
  // The CLI requires a nonzero port. Wait for the child's own listening message
  // before sending credentials in case another process claims the released port.
  const reservation = Bun.serve({ hostname: host, port: 0, fetch: () => new Response() });
  const port = String(reservation.port);
  const origin = `${directCA ? "https" : "http"}://${host}:${port}`;
  const appOrigin = gps && !directCA ? (gps.origin ?? `https://${host}`) : origin;
  await reservation.stop(true);
  const binary = directCA ? resolve("dist/aayo-direct") : executable;
  if (directCA) check(await Bun.file(binary).exists(), "Build dist/aayo-direct for --direct.");
  const child = Bun.spawn([binary, ...(mode === "demo" ? ["--demo"] : [])], {
    cwd: dir,
    env: {
      HOST: host,
      PORT: port,
      APP_ORIGIN: appOrigin,
      ...(gps && { GPS_MTLS_PORT: String(gps.json) }),
      ...(gps?.rpc && { GPS_GRPC_PORT: String(gps.rpc) }),
      WEB_ROOT: web,
      DB_PATH: join(dir, "live.sqlite"),
      SIM_FLEET: "0",
      ...(mode === "live" ? { ADMIN_PASSWORD: operator.password } : {}),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const errors = new Response(child.stderr).text();
  const timeout = setTimeout(() => child.kill("SIGKILL"), 15_000);
  try {
    if (mode !== "live") {
      const reason = mode === "demo" ? "require separate databases" : "Set ADMIN_PASSWORD";
      check(
        (await child.exited) === 1 && (await errors).includes(reason),
        `Expected startup refusal: ${reason}`,
      );
      return;
    }
    let banner = "";
    const decoder = new TextDecoder();
    const reader = child.stdout.getReader();
    while (!banner.includes("\n")) {
      const { done, value } = await reader.read();
      check(!done, "Live startup failed. Check the compiled server and frontend build.");
      banner += decoder.decode(value, { stream: true });
    }
    check(banner.includes(`live GPS · ${appOrigin}`), "Unexpected server mode or origin");
    if (directCA) unlinkSync(join(dir, "direct.key"));
    return { origin, appOrigin, child };
  } catch (error) {
    child.kill("SIGKILL");
    await child.exited;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export function client(origin: string, appOrigin: string, tls?: Bun.TLSOptions) {
  return async function request(
    path: string,
    status = 200,
    body?: unknown,
    headers: Record<string, string> = {},
    method = body === undefined ? "GET" : path === "/api/preferences" ? "PUT" : "POST",
  ) {
    check(!interrupted, "Interrupted.");
    const response = await fetch(origin + path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Origin: appOrigin, "Content-Type": "application/json", ...headers },
      redirect: "error",
      tls,
      proxy: false,
      verbose: false,
      keepalive: false,
      signal: AbortSignal.timeout(5000),
    });
    check(response.status === status, `${path}: expected ${status}, got ${response.status}`);
    return response;
  };
}

export type RequestApi = ReturnType<typeof client>;

export async function live<T>(
  dir: string,
  run: (request: RequestApi, network: Network, origin: string, pid: number) => Promise<T>,
  gps?: GpsPorts,
  directCA?: string,
) {
  const server = await launch(dir, "live", gps, directCA);
  check(server, "Live process missing");
  const { child, origin } = server;
  try {
    const request = client(origin, server.appOrigin, directCA ? { ca: directCA } : undefined);
    const health = (await (await request("/healthz")).json()) as { status: string; mode: string };
    check(health.status === "ok" && health.mode === "live", "Expected healthy live server");
    check((await request("/")).headers.get("Content-Type")?.includes("text/html"), "Missing UI");
    const network = (await (await request("/api/network")).json()) as Network;
    check(network.demo === false, "Network marked as demo");
    return await run(request, network, origin, child.pid);
  } finally {
    child.kill("SIGTERM");
    const timeout = setTimeout(() => child.kill("SIGKILL"), 5000);
    const code = await child.exited;
    clearTimeout(timeout);
    check(code === 0, "Live server did not shut down cleanly");
  }
}

export async function signIn(request: RequestApi, credentials = operator, register = false) {
  const response = await request(register ? "/api/register" : "/api/session", 200, credentials);
  const cookie = response.headers.get("Set-Cookie");
  if (response.url.startsWith("https:"))
    check(cookie?.includes("Secure") && cookie.includes("HttpOnly"), "Insecure session cookie.");
  const Cookie = cookie?.split(";")[0];
  const session = (await response.json()) as Session;
  const role = credentials.username === operator.username ? "admin" : "user";
  check(Cookie && session.authenticated && session.demoLogin === false, "Expected live session");
  check(
    session.user?.role === role && session.user.username === credentials.username,
    "Wrong account",
  );
  return { headers: { Cookie }, user: session.user };
}
