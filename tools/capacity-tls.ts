import { readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { ClientTLS } from "../backend/src/simulator";
import { check } from "./live-server";

export type Endpoint = {
  origin: string;
  proxyPid?: number;
  ca?: string;
  hardware?: { origin: string; tls: ClientTLS };
};

const host = "127.0.0.1";
const reserve = () => Bun.serve({ hostname: host, port: 0, fetch: () => new Response() });

export async function gpsPorts() {
  const json = reserve();
  const rpc = reserve();
  const ports = { json: Number(json.port), rpc: Number(rpc.port) };
  await Promise.all([json.stop(true), rpc.stop(true)]);
  return ports;
}

function certificate(dir: string, name: "loopback" | "gateway", extension: string) {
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
      "-addext",
      extension,
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  check(generated.success, "OpenSSL failed to issue the temporary certificate.");
  return { cert: readFileSync(cert, "utf8"), key };
}

/** Exercise the deployment proxy without a DNS lookup, public listener,
 * installed trust root or production key. Only this client trusts the
 * one-off certificate. Caddy keeps its state in the disposable run folder. */
export async function withProxy(
  dir: string,
  upstream: string,
  run: (endpoint: Endpoint) => Promise<void>,
  gps?: Awaited<ReturnType<typeof gpsPorts>>,
) {
  const caddy = process.env.AAYO_TEST_CADDY;
  check(caddy, "The https profile requires caddy on PATH.");
  const socket = reserve();
  const origin = `https://${host}:${socket.port}`;
  const fleet = gps ? reserve() : undefined;
  const privateOrigin = `https://localhost:${fleet?.port}`;
  await socket.stop(true);
  await fleet?.stop(true);
  const { cert: ca, key } = certificate(dir, "loopback", `subjectAltName=IP:${host},DNS:localhost`);
  const site = readFileSync("deploy/Caddyfile", "utf8")
    .replace("transit.example.org {", `${origin} {\n bind ${host}\n tls loopback.crt loopback.key`)
    .replace("127.0.0.1:3000", new URL(upstream).host);
  check(
    site.includes(`bind ${host}`) && site.includes(`reverse_proxy ${new URL(upstream).host}`),
    "Expected the loopback proxy template.",
  );
  let config = `{\n admin off\n persist_config off\n auto_https off\n}\n${site}`;
  let hardware: Endpoint["hardware"];
  if (gps) {
    const client = certificate(dir, "gateway", "extendedKeyUsage=clientAuth");
    hardware = {
      origin: privateOrigin,
      tls: { ca, cert: client.cert, key: readFileSync(client.key, "utf8") },
    };
    unlinkSync(client.key);
    const rpc = readFileSync("deploy/Caddyfile.grpc", "utf8");
    const gpsSite = readFileSync("deploy/Caddyfile.gps", "utf8")
      .replace("gps.example.org {", `${privateOrigin} {\n bind ${host}`)
      .replace("tls {", "tls loopback.crt loopback.key {")
      .replace("/etc/caddy/fleet-ca.pem", "gateway.crt")
      .replace("# import Caddyfile.grpc", rpc)
      .replaceAll(`${host}:3001`, `${host}:${gps.json}`)
      .replaceAll(`${host}:3002`, `${host}:${gps.rpc}`);
    check(
      gpsSite.includes(`bind ${host}`) &&
        !gpsSite.includes("example.org") &&
        gpsSite.includes("require_and_verify") &&
        gpsSite.includes(`h2c://${host}:${gps.rpc}`),
      "Expected the private GPS proxy template.",
    );
    config += `\n${gpsSite}`;
  }
  const proxy = Bun.spawn([caddy, "run", "--config", "-", "--adapter", "caddyfile"], {
    cwd: dir,
    env: { HOME: dir, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir, GOMAXPROCS: "4" },
    stdin: new TextEncoder().encode(config),
    stdout: "ignore",
    stderr: "ignore",
  });
  try {
    const tls = { ca };
    const deadline = performance.now() + 5000;
    for (;;) {
      check(proxy.exitCode === null && performance.now() < deadline, "Local HTTPS startup failed.");
      const res = await fetch(`${origin}/healthz`, {
        proxy: false,
        redirect: "error",
        verbose: false,
        tls,
        signal: AbortSignal.timeout(1000),
      }).catch(() => undefined);
      if (res?.ok && (await res.json()).mode === "live") break;
      await Bun.sleep(50);
    }
    unlinkSync(key);
    await run({ origin, ca, proxyPid: proxy.pid, hardware });
  } finally {
    proxy.kill("SIGTERM");
    const stop = setTimeout(() => proxy.kill("SIGKILL"), 4000);
    await proxy.exited;
    clearTimeout(stop);
  }
}
