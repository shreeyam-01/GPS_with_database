import { mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { ClientTLS } from "../../backend/src/simulator";
import { check } from "../live-server";
import { type AssetMode, assetProxy, riderProxy } from "./nginx";

export type Endpoint = {
  origin: string;
  proxyPid?: number;
  secondProxyPid?: number;
  assets?: { origin: string; ca: string };
  ca?: string;
  hardware?: { origin: string; tls: ClientTLS };
};

const host = "127.0.0.1";
export const reserve = () => Bun.serve({ hostname: host, port: 0, fetch: () => new Response() });

export async function gpsPorts() {
  const json = reserve();
  const rpc = reserve();
  const ports = { json: Number(json.port), rpc: Number(rpc.port) };
  await Promise.all([json.stop(true), rpc.stop(true)]);
  return ports;
}

export function certificate(
  dir: string,
  name: "loopback" | "gateway" | "direct" | "renewed" | "untrusted" | "worker",
  extension: string,
) {
  const cert = join(dir, `${name}.crt`);
  const key = join(dir, `${name}.key`);
  const generated = Bun.spawnSync(
    [
      "openssl",
      "req",
      "-x509",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
      "-nodes",
      "-days",
      "1",
      "-subj",
      `/CN=${name}`,
      ...(name === "worker"
        ? ["-CA", join(dir, "gateway.crt"), "-CAkey", join(dir, "gateway.key")]
        : []),
      "-addext",
      extension,
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdout: "ignore", stderr: "ignore", timeout: 10_000 },
  );
  check(generated.success, "OpenSSL failed to issue the temporary certificate.");
  return { cert: readFileSync(cert, "utf8"), key };
}

export function directCertificate(dir: string) {
  return certificate(dir, "direct", `subjectAltName=IP:${host}`).cert;
}

export async function stopProxy(p: Pick<Bun.Subprocess, "kill" | "exited">) {
  p.kill("SIGTERM");
  const stop = setTimeout(() => p.kill("SIGKILL"), 4000);
  await p.exited;
  clearTimeout(stop);
}

export async function withAssets(
  dir: string,
  endpoint: Endpoint,
  mode: AssetMode,
  run: (endpoint: Endpoint) => Promise<void>,
) {
  check(endpoint.proxyPid && !endpoint.hardware, "Expected only the rider proxy.");
  const cache = join(dir, "edge");
  mkdirSync(cache);
  const socket = reserve();
  const port = Number(socket.port);
  const assets = { origin: `https://${host}:${port}`, ca: directCertificate(cache) };
  await socket.stop(true);
  const p = assetProxy(cache, port, endpoint.origin, mode);
  try {
    // Check isolation without warming a single asset before the first guest.
    const deadline = performance.now() + 5000;
    for (;;) {
      check(p.exitCode === null && performance.now() < deadline, "Asset proxy startup failed.");
      const res = await fetch(`${assets.origin}/api/live`, {
        proxy: false,
        redirect: "error",
        tls: { ca: assets.ca },
        signal: AbortSignal.timeout(1000),
      }).catch(() => undefined);
      if (res) {
        await res.arrayBuffer();
        check(res.status === 404, "The asset proxy must reject API requests.");
        break;
      }
      await Bun.sleep(50);
    }
    unlinkSync(join(cache, "direct.key"));
    await run({ ...endpoint, assets, secondProxyPid: p.pid });
  } finally {
    await stopProxy(p);
  }
}

export function caddyProxy(
  dir: string,
  upstream: string,
  origin?: string,
  gps?: { ingest: string; json: number; rpc?: number },
) {
  const caddy = process.env.AAYO_TEST_CADDY ?? Bun.which("caddy");
  check(caddy, "This HTTPS profile requires caddy on PATH.");
  let config = "{\n admin off\n persist_config off\n auto_https off\n}\n";
  if (origin) {
    const site = readFileSync("deploy/Caddyfile", "utf8")
      .replace(
        "transit.example.org {",
        `${origin} {\n bind ${host}\n tls loopback.crt loopback.key`,
      )
      .replace("127.0.0.1:3000", new URL(upstream).host);
    check(
      site.includes(`bind ${host}`) &&
        !site.includes("example.org") &&
        site.includes(`reverse_proxy ${new URL(upstream).host}`),
      "Expected the loopback proxy template.",
    );
    config += site;
  }
  if (gps) {
    const rpc = gps.rpc ? readFileSync("deploy/Caddyfile.grpc", "utf8") : "";
    const gpsSite = readFileSync("deploy/Caddyfile.gps", "utf8")
      .replace("gps.example.org {", `${gps.ingest} {\n bind ${host}`)
      .replace("tls {", "tls loopback.crt loopback.key {")
      .replace("/etc/caddy/fleet-ca.pem", "gateway.crt")
      .replace("# import Caddyfile.grpc", rpc)
      .replaceAll(`${host}:3001`, `${host}:${gps.json}`)
      .replaceAll(`${host}:3002`, `${host}:${gps.rpc}`);
    check(
      gpsSite.includes(`bind ${host}`) &&
        !gpsSite.includes("example.org") &&
        gpsSite.includes("require_and_verify") &&
        (gps.rpc ? gpsSite.includes(`h2c://${host}:${gps.rpc}`) : !gpsSite.includes("h2c://")),
      "Expected the private GPS proxy template.",
    );
    config += `\n${gpsSite}`;
  }
  return Bun.spawn([caddy, "run", "--config", "-", "--adapter", "caddyfile"], {
    cwd: dir,
    env: { HOME: dir, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir, GOMAXPROCS: "4" },
    stdin: new TextEncoder().encode(config),
    stdout: "ignore",
    stderr: "ignore",
  });
}

/** Exercise the deployment proxy without a DNS lookup, public listener,
 * installed trust root or production key. Only this client trusts the
 * one-off certificate. Caddy keeps its state in the disposable run folder. */
export async function withProxy(
  dir: string,
  upstream: string,
  run: (endpoint: Endpoint) => Promise<void>,
  gps?: Awaited<ReturnType<typeof gpsPorts>>,
  rider: "caddy" | "nginx" | "nginx-only" | { ca: string } = "caddy",
) {
  const direct = typeof rider === "object";
  if (direct && !gps) return run({ origin: upstream, ca: rider.ca });
  const socket = reserve();
  const origin = direct ? upstream : `https://${host}:${socket.port}`;
  const fleet = gps ? reserve() : undefined;
  const fleetPort = fleet?.port;
  const privateOrigin = `https://localhost:${fleetPort}`;
  await socket.stop(true);
  await fleet?.stop(true);
  const { cert: ca, key } = certificate(dir, "loopback", `subjectAltName=IP:${host},DNS:localhost`);
  let hardware: Endpoint["hardware"];
  if (gps) {
    const client = certificate(dir, "gateway", "extendedKeyUsage=clientAuth");
    hardware = {
      origin: privateOrigin,
      tls: { ca, cert: client.cert, key: readFileSync(client.key, "utf8") },
    };
    unlinkSync(client.key);
  }
  const startCaddy = () =>
    caddyProxy(
      dir,
      upstream,
      rider === "caddy" ? origin : undefined,
      gps && { ...gps, ingest: privateOrigin },
    );
  // Save the reserved port before stop() clears it. One nginx process can
  // own both listeners; only the split configuration starts a second proxy.
  const single = rider === "nginx-only";
  const managed = gps && fleetPort ? { ...gps, port: fleetPort } : undefined;
  check(!single || managed, "Expected the private GPS listener.");
  const proxy =
    rider === "nginx" || single
      ? riderProxy(dir, origin, upstream, single ? managed : undefined)
      : startCaddy();
  const processes = [proxy];
  try {
    // The original --nginx rider comparison keeps Caddy on managed GPS.
    const gpsProxy = rider === "nginx" && hardware ? startCaddy() : undefined;
    if (gpsProxy) processes.push(gpsProxy);
    const tls = direct ? rider : { ca };
    const deadline = performance.now() + 5000;
    for (;;) {
      check(
        processes.every((p) => p.exitCode === null) && performance.now() < deadline,
        "Local HTTPS startup failed.",
      );
      const res = await fetch(`${origin}/healthz`, {
        proxy: false,
        redirect: "error",
        verbose: false,
        tls,
        signal: AbortSignal.timeout(1000),
      }).catch(() => undefined);
      if (res?.ok && (await res.json()).mode === "live") {
        if (rider === "caddy" || !hardware) break;
        const fleet = await fetch(`${hardware.origin}/api/network`, {
          proxy: false,
          redirect: "error",
          tls: hardware.tls,
          signal: AbortSignal.timeout(1000),
        }).catch(() => undefined);
        if (fleet?.ok && (await fleet.json()).pairingOnly) break;
      }
      await Bun.sleep(50);
    }
    unlinkSync(key);
    await run({ origin, ca: tls.ca, proxyPid: proxy.pid, secondProxyPid: gpsProxy?.pid, hardware });
  } finally {
    await Promise.all(processes.map(stopProxy));
  }
}
