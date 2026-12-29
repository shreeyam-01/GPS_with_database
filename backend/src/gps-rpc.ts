import {
  type handleUnaryCall,
  type Metadata,
  Server,
  ServerCredentials,
  type ServerDuplexStream,
  status,
} from "@grpc/grpc-js";
import { Problem } from "./errors";
import { type Fix, type Receipt, service } from "./gps-protocol";
import { bearer, type telemetryWriter } from "./telemetry";
import { telemetry } from "./validation";

type Write = ReturnType<typeof telemetryWriter>;
type Stream = ServerDuplexStream<Fix, Receipt>;

function credential(metadata: Metadata) {
  const auth = metadata.get("authorization");
  const revision = metadata.get("if-match");
  const token = bearer(auth.length === 1 && typeof auth[0] === "string" ? auth[0] : undefined);
  if (revision.length > 1 || (revision.length && typeof revision[0] !== "string"))
    throw new Problem(422, "Invalid assignment revision.");
  return { token, expected: revision[0]?.toString() };
}

// Bind the token to the call, never the assignment: the same live SQL lookup
// as JSON must still see any rotation, disable or phone handover on each fix.
async function report(
  write: Write,
  { token, expected }: ReturnType<typeof credential>,
  { recordedAtMs, ...fields }: Fix,
): Promise<Receipt> {
  if (!Number.isSafeInteger(recordedAtMs) || Math.abs(recordedAtMs) > 8.64e15)
    throw new Problem(422, "Invalid GPS timestamp.");
  const fix = telemetry.safeParse({ ...fields, recordedAt: new Date(recordedAtMs).toISOString() });
  if (!fix.success) throw new Problem(422, "Invalid GPS reading.");
  try {
    const result = await write(fix.data, token, Date.now(), expected, "hardware");
    return { recordedAtMs, result: result === "accepted" ? "ACCEPTED" : "DUPLICATE" };
  } catch (error) {
    if (error instanceof Problem && error.code)
      return { recordedAtMs, result: error.code === "accuracy" ? "ACCURACY" : "JUMP" };
    throw error;
  }
}

function failure(error: unknown) {
  if (!(error instanceof Problem))
    return { code: status.INTERNAL, details: "Could not record GPS reading." };
  const code =
    error.status === 401
      ? status.UNAUTHENTICATED
      : error.status === 409
        ? status.FAILED_PRECONDITION
        : error.status === 429
          ? status.RESOURCE_EXHAUSTED
          : status.INVALID_ARGUMENT;
  return { code, details: error.message };
}

function track(call: Stream, write: Write) {
  const auth = credential(call.metadata);
  let ended = false;
  let busy = false;
  let device: string | undefined;
  const idle = setTimeout(() => {
    finish({ code: status.DEADLINE_EXCEEDED, details: "GPS stream idle." });
  }, 45_000);
  function finish(error?: ReturnType<typeof failure>) {
    if (ended) return;
    ended = true;
    clearTimeout(idle);
    if (call.cancelled) return;
    if (error) call.emit("error", error);
    else call.end();
  }
  call.once("cancelled", () => finish());
  call.once("end", () => {
    if (!busy) finish();
  });
  async function receive(fix: Fix) {
    if (ended) return;
    // Pause the readable side until the commit and the corresponding
    // response have completed. Never queue an unbounded chain of promises.
    call.pause();
    busy = true;
    device ??= fix.deviceId;
    if (device !== fix.deviceId) throw new Problem(401, "One device per stream.");
    const receipt = await report(write, auth, fix);
    if (ended) return;
    call.write(receipt, (error?: Error | null) => {
      if (ended) return;
      busy = false;
      if (error || call.readableEnded) return finish(error ? failure(error) : undefined);
      idle.refresh();
      call.resume();
    });
  }
  call.on("data", (fix: Fix) => {
    void receive(fix).catch((error) => finish(failure(error)));
  });
}

/** Loopback HTTP/2 upstream for the client-authenticated GPS site only. */
export async function listen(port: number, write: Write) {
  const rpc = new Server({
    "grpc.max_receive_message_length": 1024,
    "grpc.max_send_message_length": 1024,
    "grpc.max_concurrent_streams": 256,
    "grpc.enable_channelz": 0,
  });
  const single: handleUnaryCall<Fix, Receipt> = (call, reply) => {
    // Credential parsing can fail before the writer returns a promise.
    const receive = async () => report(write, credential(call.metadata), call.request);
    void receive().then(
      (receipt) => reply(null, receipt),
      (error) => reply(failure(error)),
    );
  };
  rpc.addService(service, {
    Report: single,
    Track(call: Stream) {
      try {
        track(call, write);
      } catch (error) {
        call.emit("error", failure(error));
      }
    },
  });
  const boundPort = await new Promise<number>((resolve, reject) => {
    rpc.bindAsync(`127.0.0.1:${port}`, ServerCredentials.createInsecure(), (error, bound) => {
      if (!error) return resolve(bound);
      rpc.forceShutdown();
      reject(error);
    });
  });
  async function stop() {
    // A shift-long Track call cannot drain by itself. With Channelz off,
    // grpc-js 1.14 tracks sessions per port but forceShutdown misses them.
    // Allow a final receipt, then disconnect even an idle tracker.
    rpc.drain(`127.0.0.1:${boundPort}`, 100);
    await new Promise<void>((resolve, reject) => {
      rpc.tryShutdown((error) => (error ? reject(error) : resolve()));
    });
    // Flush any SQLite write already queued in this turn.
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return { port: boundPort, stop };
}
