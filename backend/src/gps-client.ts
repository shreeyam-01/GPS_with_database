import type { Telemetry } from "@aayo/transit";
import { Client, type ClientDuplexStream, credentials, Metadata, status } from "@grpc/grpc-js";
import { type Fix, type Receipt, service } from "./gps-protocol";
import type { ClientTLS, Simulated } from "./simulator";

type Stream = ClientDuplexStream<Fix, Receipt>;

// The staging worker acts as a gateway: several independent device streams
// can share one authenticated TLS connection. Only one fix can await a reply.
export function deviceStream(
  client: Client,
  unit: Pick<Simulated, "deviceId" | "token" | "revision">,
) {
  const headers = new Metadata();
  headers.set("authorization", `Bearer ${unit.token}`);
  if (unit.revision) headers.set("if-match", `"${unit.revision}"`);
  let stream: Stream | undefined;
  let refused = false;
  let waiting: ((receipt?: Receipt) => void) | undefined;
  function open() {
    const method = service.Track;
    const next = client.makeBidiStreamRequest<Fix, Receipt>(
      method.path,
      method.requestSerialize,
      method.responseDeserialize,
      headers,
    );
    function lost(error?: { code?: number }) {
      if (stream !== next) return;
      if (error?.code === status.UNAUTHENTICATED || error?.code === status.PERMISSION_DENIED)
        refused = true;
      stream = undefined;
      waiting?.();
    }
    next.on("error", lost);
    next.on("end", lost);
    next.on("data", (receipt: Receipt) => {
      if (stream === next) waiting?.(receipt);
    });
    return next;
  }
  async function report({ recordedAt, ...fix }: Telemetry) {
    if (refused || fix.deviceId !== unit.deviceId) throw new Error("Check GPS device credentials.");
    if (waiting) throw new Error("GPS report still pending.");
    const recordedAtMs = Date.parse(recordedAt);
    stream ??= open();
    const active = stream;
    return new Promise<Receipt["result"]>((resolve, reject) => {
      const timer = setTimeout(() => waiting?.(), 4000);
      waiting = (receipt) => {
        clearTimeout(timer);
        waiting = undefined;
        if (receipt?.recordedAtMs === recordedAtMs) {
          if (receipt.result === "ACCEPTED" || receipt.result === "DUPLICATE")
            return resolve(receipt.result);
          if (receipt.result === "ACCURACY" || receipt.result === "JUMP")
            return reject(new Error("GPS reading rejected."));
        }
        stream = undefined;
        active.cancel();
        reject(new Error("Missing GPS acknowledgement."));
      };
      active.write({ ...fix, recordedAtMs });
    });
  }
  return { report, cancel: () => stream?.cancel() };
}

export function gateway(url: URL, tls: ClientTLS, units: Simulated[]) {
  const auth = credentials.createSsl(
    tls.ca ? Buffer.from(tls.ca) : null,
    Buffer.from(tls.key),
    Buffer.from(tls.cert),
  );
  const clients: Client[] = [];
  const senders = new Map<Simulated, ReturnType<typeof deviceStream>>();
  for (const [i, unit] of units.entries()) {
    // Leave room for stream churn below the proxy's HTTP/2 concurrency cap.
    if (i % 64 === 0)
      clients.push(
        new Client(url.host, auth, {
          "grpc.enable_http_proxy": 0,
          "grpc.enable_retries": 0,
          "grpc.use_local_subchannel_pool": 1,
          "grpc.max_receive_message_length": 1024,
        }),
      );
    senders.set(unit, deviceStream(clients[clients.length - 1], unit));
  }
  function report(unit: Simulated, fix: Telemetry) {
    const send = senders.get(unit);
    if (!send) throw new Error("Unknown GPS sender.");
    return send.report(fix);
  }
  function close() {
    // Closing a gRPC client alone lets existing streams finish on their own.
    // End them now so a stopped worker cannot keep a live GPS channel open.
    for (const sender of senders.values()) sender.cancel();
    for (const client of clients) client.close();
  }
  return { report, close, [Symbol.dispose]: close };
}
