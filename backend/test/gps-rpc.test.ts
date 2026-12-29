import { expect, test } from "bun:test";
import { once } from "node:events";
import { Client, credentials, Metadata, status } from "@grpc/grpc-js";
import { pilot, validateCatalogue } from "../src/catalogue";
import { openDatabase } from "../src/database";
import { FleetStore, issueToken } from "../src/fleet";
import { deviceStream } from "../src/gps-client";
import { type Fix, type Receipt, service } from "../src/gps-protocol";
import { listen } from "../src/gps-rpc";
import { telemetryWriter } from "../src/telemetry";

async function fixture() {
  const db = openDatabase(":memory:", false);
  const store = new FleetStore(db, validateCatalogue(pilot, false));
  const start = Date.now();
  store.saveVehicle({ id: "bus1", name: "Test bus", routeId: "B1" }, true, start);
  const { token } = store.addDevice("gps1", "bus1", start);
  const { revision } = store.fleet(start).devices[0];
  const write = telemetryWriter(store);
  // Fix receipt time for the rate-limit test, including on a slow CI host.
  let now = start;
  const server = await listen(0, (fix, key, _time, revision, policy) =>
    write(fix, key, now, revision, policy),
  );
  const client = new Client(`127.0.0.1:${server.port}`, credentials.createInsecure(), {
    "grpc.enable_http_proxy": 0,
  });
  const fix: Fix = {
    deviceId: "gps1",
    recordedAtMs: start,
    latitude: 27.70615,
    longitude: 85.31622,
    speedKmph: 0,
    headingDegrees: 0,
  };
  function auth(key = token) {
    const headers = new Metadata();
    headers.set("authorization", `Bearer ${key}`);
    return headers;
  }
  const options = { deadline: Date.now() + 4000 };
  function report(input: Partial<Fix>, headers = auth()) {
    const method = service.Report;
    return new Promise<Receipt>((resolve, reject) => {
      client.makeUnaryRequest<Partial<Fix>, Receipt>(
        method.path,
        method.requestSerialize,
        method.responseDeserialize,
        input,
        headers,
        options,
        (error, receipt) => {
          if (error || !receipt) reject(error ?? new Error("Missing GPS receipt"));
          else resolve(receipt);
        },
      );
    });
  }
  function track(headers = auth()) {
    const method = service.Track;
    return client.makeBidiStreamRequest<Fix, Receipt>(
      method.path,
      method.requestSerialize,
      method.responseDeserialize,
      headers,
      options,
    );
  }
  let stopped: Promise<void> | undefined;
  function stop() {
    stopped ??= server.stop();
    return stopped;
  }
  return {
    store,
    fix,
    start,
    auth,
    report,
    revision,
    track,
    stop,
    sender: () => deviceStream(client, { token, deviceId: fix.deviceId, revision }),
    advance: (ms: number) => {
      now += ms;
    },
    async [Symbol.asyncDispose]() {
      client.close();
      await stop();
      db.close();
    },
  };
}

test("a gRPC fix needs authorization, a current assignment and explicit motion", async () => {
  await using f = await fixture();
  const { fix, auth, report } = f;
  await expect(report(fix, new Metadata())).rejects.toMatchObject({ code: status.UNAUTHENTICATED });
  await expect(report(fix, auth(issueToken()))).rejects.toMatchObject({
    code: status.UNAUTHENTICATED,
  });
  const wrong = auth();
  wrong.set("if-match", '"old"');
  await expect(report(fix, wrong)).rejects.toMatchObject({ code: status.FAILED_PRECONDITION });
  for (const invalid of [
    { speedKmph: undefined },
    { headingDegrees: undefined },
    { headingDegrees: 360 },
    { accuracyM: 0 },
    { latitude: Number.NaN },
    { recordedAtMs: f.start - 91_000 },
  ]) {
    await expect(report({ ...fix, ...invalid })).rejects.toMatchObject({
      code: status.INVALID_ARGUMENT,
    });
  }
  expect((await report({ ...fix, accuracyM: 31 })).result).toBe("ACCURACY");
  expect(f.store.snapshot(f.start).vehicles).toHaveLength(0);
  const current = auth();
  current.set("if-match", `"${f.revision}"`);
  expect(await report(fix, current)).toEqual({ result: "ACCEPTED", recordedAtMs: f.start });
  expect((await report(fix)).result).toBe("DUPLICATE");
  expect(f.store.snapshot(f.start).vehicles[0]).toMatchObject({
    id: "bus1",
    recordedAt: f.start,
    speed: 0,
    heading: 0,
  });
  await expect(report({ ...fix, speedKmph: 1 })).rejects.toMatchObject({
    code: status.FAILED_PRECONDITION,
  });
});

test("Track rechecks a token after each receipt even on the same stream", async () => {
  await using f = await fixture();
  const stream = f.track();
  stream.write(f.fix);
  expect((await once(stream, "data"))[0]).toEqual({ result: "ACCEPTED", recordedAtMs: f.start });
  stream.write(f.fix);
  expect((await once(stream, "data"))[0].result).toBe("DUPLICATE");
  const replacement = f.store.rotate(f.fix.deviceId, Date.now(), `"${f.revision}"`);
  const refused = once(stream, "error");
  stream.write(f.fix);
  expect((await refused)[0].code).toBe(status.UNAUTHENTICATED);
  expect(f.store.snapshot(Date.now()).vehicles).toHaveLength(0);
  const fix = { ...f.fix, recordedAtMs: Date.now() };
  f.advance(fix.recordedAtMs - f.start);
  expect((await f.report(fix, f.auth(replacement.token))).result).toBe("ACCEPTED");
});

test("a stream and a single call share rate limits and the last committed fix", async () => {
  await using f = await fixture();
  const stream = f.track();
  stream.write(f.fix);
  expect((await once(stream, "data"))[0].result).toBe("ACCEPTED");
  const next = { ...f.fix, recordedAtMs: f.start + 250 };
  f.advance(249);
  await expect(f.report(next)).rejects.toMatchObject({ code: status.RESOURCE_EXHAUSTED });
  f.advance(1);
  expect((await f.report(next)).result).toBe("ACCEPTED");
  const refused = once(stream, "error");
  stream.write({ ...next, deviceId: "gps2" });
  expect((await refused)[0].code).toBe(status.UNAUTHENTICATED);
  await expect(f.report({ ...next, deviceId: "x".repeat(1024) })).rejects.toMatchObject({
    code: status.RESOURCE_EXHAUSTED,
  });
  expect(f.store.snapshot(f.start + 250).vehicles[0].recordedAt).toBe(next.recordedAtMs);
});

test("Track drains buffered retries in order before acknowledging a half-close", async () => {
  await using f = await fixture();
  const stream = f.track();
  const receipts: Receipt[] = [];
  stream.on("data", (r: Receipt) => receipts.push(r));
  const end = once(stream, "end");
  for (let i = 0; i < 32; i++) stream.write(f.fix);
  stream.end();
  await end;
  expect(receipts.map((r) => r.result)).toEqual(["ACCEPTED", ...Array(31).fill("DUPLICATE")]);
  expect(receipts.every((r) => r.recordedAtMs === f.start)).toBe(true);
});

test("Track requires credentials at open and releases an active call on server shutdown", async () => {
  await using f = await fixture();
  const anonymous = f.track(new Metadata());
  const refused = once(anonymous, "error");
  anonymous.write(f.fix);
  expect((await refused)[0].code).toBe(status.UNAUTHENTICATED);
  const stream = f.track();
  stream.write(f.fix);
  expect((await once(stream, "data"))[0].result).toBe("ACCEPTED");
  const terminated = once(stream, "error");
  await f.stop();
  expect((await terminated)[0].code).not.toBe(status.DEADLINE_EXCEEDED);
  expect(f.store.snapshot(f.start).vehicles[0].recordedAt).toBe(f.start);
});

test("a sender keeps one fix in flight and can reopen a terminated stream", async () => {
  await using f = await fixture();
  const sender = f.sender();
  const { recordedAtMs, ...fields } = f.fix;
  const fix = { ...fields, recordedAt: new Date(recordedAtMs).toISOString() };
  try {
    const first = sender.report(fix);
    await expect(sender.report(fix)).rejects.toThrow("pending");
    expect(await first).toBe("ACCEPTED");
    await expect(sender.report({ ...fix, headingDegrees: 360 })).rejects.toThrow();
    expect(await sender.report(fix)).toBe("DUPLICATE");
    await expect(sender.report({ ...fix, deviceId: "gps2" })).rejects.toThrow("device");
    f.store.rotate(fix.deviceId, f.start, `"${f.revision}"`);
    await expect(sender.report(fix)).rejects.toThrow("acknowledgement");
    await expect(sender.report(fix)).rejects.toThrow("credentials");
  } finally {
    sender.cancel();
  }
});
