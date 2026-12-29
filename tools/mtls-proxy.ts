import { X509Certificate } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { connect } from "node:tls";
import { riderProxy, testNginx } from "./benchmarks/nginx";
import { caddyProxy, certificate, reserve, stopProxy } from "./benchmarks/tls";
import { check } from "./live-server";

const host = "127.0.0.1";
type Proxy = Pick<Bun.Subprocess, "exitCode" | "kill" | "exited">;
type Site = {
  tls: { ca: string; key: string; cert: string };
  reload?: () => Promise<void>;
};

export async function listeners(grpc: boolean) {
  const sockets = Array.from({ length: 3 + Number(grpc) }, reserve);
  const [json, fleet, publicPort, rpc] = sockets.map((s) => Number(s.port));
  await Promise.all(sockets.map((s) => s.stop(true)));
  return {
    json,
    port: fleet,
    rpc,
    ingest: `https://localhost:${fleet}`,
    origin: `https://${host}:${publicPort}`,
  };
}

function install(dir: string, name: string) {
  for (const ext of ["crt", "key"]) {
    // nginx may reuse a cached certificate if the inode is unchanged.
    const next = join(dir, `next.${ext}`);
    copyFileSync(join(dir, `${name}.${ext}`), next);
    renameSync(next, join(dir, `rider.${ext}`));
  }
}

async function rotate(dir: string, origin: string, server: Proxy, ca: string) {
  const renewed = certificate(dir, "renewed", `subjectAltName=IP:${host}`);
  const trust = [ca, renewed.cert];
  for (const name of ["renewed", "loopback"]) {
    install(dir, name);
    const expected = new X509Certificate(readFileSync(join(dir, "rider.crt")));
    testNginx(dir);
    server.kill("SIGHUP");
    const deadline = performance.now() + 5000;
    let since = 0;
    for (;;) {
      check(server.exitCode === null && performance.now() < deadline, "nginx reload failed.");
      const poll = await fetch(`${origin}/api/live`, {
        tls: { ca: trust },
        keepalive: false,
        proxy: false,
        redirect: "error",
        signal: AbortSignal.timeout(4000),
      });
      check(
        poll.ok && Array.isArray((await poll.json()).vehicles),
        "Rider poll failed during reload.",
      );
      const socket = connect({
        host,
        port: Number(new URL(origin).port),
        ca: trust,
        ALPNProtocols: ["h2"],
      });
      try {
        await once(socket, "secureConnect", { signal: AbortSignal.timeout(4000) });
        check(socket.authorized && socket.alpnProtocol === "h2", "Expected verified rider HTTP/2.");
        // Old and new workers can both accept connections while nginx drains.
        if (!socket.getPeerCertificate().raw.equals(expected.raw)) since = 0;
        else if (!since) since = performance.now();
        else if (performance.now() - since >= 250) break;
      } finally {
        socket.destroy();
      }
      await Bun.sleep(20);
    }
  }
}

export async function withSites(
  dir: string,
  ports: Awaited<ReturnType<typeof listeners>>,
  upstream: string,
  mode: "nginx" | "nginx-only" | "caddy",
  run: (site: Site) => Promise<void>,
) {
  const { origin, ingest } = ports;
  const { cert: ca } = certificate(dir, "loopback", `subjectAltName=IP:${host},DNS:localhost`);
  const issuer = certificate(dir, "gateway", "basicConstraints=critical,CA:TRUE");
  const issue = (name: "worker" | "untrusted") => {
    const { cert, key } = certificate(dir, name, "extendedKeyUsage=clientAuth");
    return { ca, cert, key: readFileSync(key, "utf8") };
  };
  const tls = issue("worker");
  unlinkSync(issuer.key);
  const other = issue("untrusted");
  const processes: Proxy[] = [];
  const single = mode === "nginx-only";
  let reload: Site["reload"];
  try {
    if (mode !== "caddy") {
      install(dir, "loopback");
      const rider = riderProxy(dir, origin, upstream, single ? ports : undefined, true);
      processes.push(rider);
      reload = () => rotate(dir, origin, rider, ca);
    }
    if (!single)
      processes.push(caddyProxy(dir, upstream, mode === "caddy" ? origin : undefined, ports));
    const deadline = performance.now() + 5000;
    const request = (url: string, credentials: Bun.TLSOptions) =>
      fetch(url, {
        tls: credentials,
        proxy: false,
        keepalive: false,
        redirect: "error",
        signal: AbortSignal.timeout(4000),
      });
    for (;;) {
      check(
        processes.every((p) => p.exitCode === null) && performance.now() < deadline,
        "Proxy startup failed.",
      );
      const health = await request(`${origin}/healthz`, { ca }).catch(() => undefined);
      const network = await request(`${ingest}/api/network`, tls).catch(() => undefined);
      if (
        health?.ok &&
        network?.ok &&
        (await health.json()).mode === "live" &&
        (await network.json()).pairingOnly
      )
        break;
      await Bun.sleep(50);
    }
    // nginx returns 403. Caddy closes TLS (Bun surfaces the alert as EPROTO).
    // Both requests are bracketed by successful calls with the issued certificate.
    for (const invalid of [{ ca }, other]) {
      const response = await request(`${ingest}/api/network`, invalid).catch(
        (error: NodeJS.ErrnoException) => {
          check(
            !single &&
              [
                "EPROTO",
                "ECONNRESET",
                "ConnectionClosed",
                "ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED",
                "ERR_SSL_TLSV1_ALERT_UNKNOWN_CA",
              ].includes(error.code ?? ""),
            `Unexpected GPS handshake failure (${error.code ?? "no code"}).`,
          );
        },
      );
      check(
        single ? response?.status === 403 : !response,
        "Expected an unverified GPS client to be refused.",
      );
    }
    await run({ tls, reload });
  } finally {
    await Promise.all(processes.map(stopProxy));
  }
}
