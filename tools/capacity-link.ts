import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { pipeline, Transform } from "node:stream";
import type { Endpoint } from "./capacity-tls";
import { check } from "./live-server";

export type Link = {
  mbps: number;
  connections: number;
  bytes: number;
  maxWaitMs: number;
  firstUntil: number;
  firstBytes: number;
};

/** Pace all downstream TLS bytes on one shared link. The client still verifies
 * the server certificate. No OS network settings or external addresses are used. */
export async function withLink(
  endpoint: Endpoint,
  mbps: number,
  run: (address: Endpoint, link: Link) => Promise<void>,
) {
  const host = "127.0.0.1";
  const upstream = new URL(endpoint.origin);
  check(
    upstream.hostname === host && upstream.protocol === "https:" && (mbps === 500 || mbps === 1000),
    "Expected a local HTTPS capacity trial.",
  );
  const link = { mbps, connections: 0, bytes: 0, maxWaitMs: 0, firstUntil: 0, firstBytes: 0 };
  const clients = new Set<Socket>();
  let available = 0;
  const server = createServer((client) => {
    link.connections++;
    clients.add(client);
    const proxy = connect(Number(upstream.port), host);
    client.setNoDelay();
    proxy.setNoDelay();
    const pace = new Transform({
      transform(chunk, _, done) {
        // Reserve time for the encrypted payload plus 6% packet overhead.
        // Allow one millisecond of idle credit to avoid a timer per small
        // write. Stream backpressure bounds the data waiting per socket.
        const now = performance.now();
        available = Math.max(available, now - 1) + (chunk.length * 8 * 1.06) / (mbps * 1000);
        const wait = available - now;
        const send = () => {
          link.bytes += chunk.length;
          if (performance.now() < link.firstUntil) link.firstBytes += chunk.length;
          done(null, chunk);
        };
        if (wait <= 0) return send();
        link.maxWaitMs = Math.max(link.maxWaitMs, wait);
        setTimeout(send, Math.ceil(wait));
      },
    });
    client.pipe(proxy);
    pipeline(proxy, pace, client, () => {
      clients.delete(client);
      client.destroy();
      proxy.destroy();
    });
  });
  server.listen(0, host);
  await once(server, "listening");
  try {
    const address = server.address();
    check(address && typeof address === "object", "Missing loopback link.");
    await run({ ...endpoint, origin: `https://${host}:${address.port}` }, link);
  } finally {
    server.close();
    for (const client of clients) client.destroy();
  }
}
