import { readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { check } from "./live-server";

export type Endpoint = { origin: string; proxyPid?: number; ca?: string };

/** Exercise the deployment proxy without a DNS lookup, public listener,
 * installed trust root or production key. Only this client trusts the
 * one-off certificate. Caddy keeps its state in the disposable run folder. */
export async function withProxy(
  dir: string,
  upstream: string,
  run: (endpoint: Endpoint) => Promise<void>,
) {
  const caddy = process.env.AAYO_TEST_CADDY;
  check(caddy, "The https profile requires caddy on PATH.");
  const host = "127.0.0.1";
  const socket = Bun.serve({ hostname: host, port: 0, fetch: () => new Response() });
  const origin = `https://${host}:${socket.port}`;
  await socket.stop(true);
  const cert = join(dir, "loopback.crt");
  const key = join(dir, "loopback.key");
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
      `/CN=${host}`,
      "-addext",
      `subjectAltName=IP:${host}`,
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  check(generated.success, "OpenSSL failed to issue the temporary certificate.");
  const ca = readFileSync(cert, "utf8");
  const site = readFileSync("deploy/Caddyfile", "utf8")
    .replace("transit.example.org {", `${origin} {\n bind ${host}\n tls loopback.crt loopback.key`)
    .replace("127.0.0.1:3000", new URL(upstream).host);
  check(
    site.includes(`bind ${host}`) && site.includes(`reverse_proxy ${new URL(upstream).host}`),
    "Expected the loopback proxy template.",
  );
  const config = `{\n admin off\n persist_config off\n auto_https off\n}\n${site}`;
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
    await run({ origin, ca, proxyPid: proxy.pid });
  } finally {
    proxy.kill("SIGTERM");
    const stop = setTimeout(() => proxy.kill("SIGKILL"), 4000);
    await proxy.exited;
    clearTimeout(stop);
  }
}
