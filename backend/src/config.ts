export type Settings = {
  practice?: { seed: string; binary: string };
  demo: boolean;
  size: number;
  gpsPercent?: number;
  scheduled?: boolean;
  gaps?: boolean;
  host: string;
  port: number;
  gpsPort?: number;
  grpcPort?: number;
  origin: string;
  database: string;
  webRoot: string;
  networkPath?: string;
  passwordHash: string | null;
};

const loopback = new Set(["127.0.0.1", "localhost"]);
// About 10% of the historical 5,295 regular-route vehicles (docs/simulation.md).
export const DEFAULT_DEMO_FLEET = 530;

function integer(value: string, label: string, min: number, max: number) {
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < min || n > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}.`);
  }
  return n;
}

export async function settings(
  env: Record<string, string | undefined>,
  demo: boolean,
): Promise<Settings> {
  const port = integer(env.PORT ?? "3000", "PORT", 1, 65535);
  if (demo && env.SIM_PROFILE && !["scheduled", "traffic"].includes(env.SIM_PROFILE))
    throw new Error("SIM_PROFILE must be traffic or scheduled.");
  const host = env.HOST ?? "127.0.0.1";
  const origin = new URL(env.APP_ORIGIN ?? `http://127.0.0.1:${port}`);
  if (origin.href !== `${origin.origin}/` || !["http:", "https:"].includes(origin.protocol)) {
    throw new Error("APP_ORIGIN must be an HTTP(S) origin with no path or credentials.");
  }
  if (demo && (!loopback.has(host) || !loopback.has(origin.hostname))) {
    throw new Error("The demo is local only. Use a loopback host and origin.");
  }
  if ((!loopback.has(host) || !loopback.has(origin.hostname)) && origin.protocol !== "https:") {
    throw new Error("Set APP_ORIGIN to the HTTPS origin of your reverse proxy.");
  }
  const gpsPort =
    env.GPS_MTLS_PORT === undefined
      ? undefined
      : integer(env.GPS_MTLS_PORT, "GPS_MTLS_PORT", 1, 65535);
  if (
    gpsPort !== undefined &&
    (demo || host !== "127.0.0.1" || gpsPort === port || origin.protocol !== "https:")
  ) {
    throw new Error(
      "GPS_MTLS_PORT requires live mode, HOST=127.0.0.1, a separate port and an HTTPS APP_ORIGIN.",
    );
  }
  const grpcPort =
    env.GPS_GRPC_PORT === undefined
      ? undefined
      : integer(env.GPS_GRPC_PORT, "GPS_GRPC_PORT", 1, 65535);
  if (grpcPort !== undefined && (!gpsPort || grpcPort === port || grpcPort === gpsPort))
    throw new Error("GPS_GRPC_PORT requires GPS_MTLS_PORT and a third, distinct loopback port.");
  if (
    !demo &&
    (!env.ADMIN_PASSWORD ||
      env.ADMIN_PASSWORD.trim().length < 16 ||
      env.ADMIN_PASSWORD.length > 256)
  ) {
    throw new Error(
      "Set ADMIN_PASSWORD to a unique password of 16–256 characters before starting live mode.",
    );
  }
  const passwordHash = env.ADMIN_PASSWORD
    ? await Bun.password.hash(env.ADMIN_PASSWORD, "argon2id")
    : null;
  return {
    demo,
    scheduled: demo && env.SIM_PROFILE === "scheduled",
    gaps: demo && integer(env.SIM_GAPS ?? "1", "SIM_GAPS", 0, 1) === 1,
    gpsPercent:
      demo && env.SIM_GPS_PERCENT !== undefined
        ? integer(env.SIM_GPS_PERCENT, "SIM_GPS_PERCENT", 0, 100)
        : undefined,
    host,
    port,
    gpsPort,
    grpcPort,
    origin: origin.origin,
    passwordHash,
    size: demo ? integer(env.SIM_FLEET ?? String(DEFAULT_DEMO_FLEET), "SIM_FLEET", 0, 2000) : 0,
    database: env.DB_PATH || (demo ? "data/demo.sqlite" : "data/live.sqlite"),
    webRoot: env.WEB_ROOT || "frontend/dist",
    networkPath: env.NETWORK_PATH || undefined,
  };
}
