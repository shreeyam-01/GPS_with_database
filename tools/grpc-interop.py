"""Independent wire check. Bun owns the proxy, HTTPS calls and disposable fleet."""

import json
from pathlib import Path
import queue
import secrets
import sys
import time

import grpc
from grpc_tools import protoc


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def refused(code, action):
    try:
        action()
    except grpc.RpcError as error:
        check(error.code() == code, f"Expected {code}, got {error.code()}")
        return
    raise RuntimeError(f"Expected {code}, got success")


def exchange(event):
    # Wait for the matching HTTPS operation before continuing on this channel.
    print(event, flush=True)
    return input()


def exercise(channel, token, reload):
    import telemetry_pb2 as messages
    from telemetry_pb2_grpc import TelemetryStub

    stub = TelemetryStub(channel)
    auth = (("authorization", "Bearer " + token),)
    start = time.time_ns() // 1_000_000
    data = dict(device_id="gps2", recorded_at_ms=start, latitude=27.70615,
                longitude=85.31622, speed_kmph=0, heading_degrees=0, accuracy_m=8.25)
    fix = messages.Fix(**data)
    receipt = messages.Receipt

    def report(reading, headers=auth):
        return stub.Report(reading, metadata=headers, timeout=4)

    refused(grpc.StatusCode.UNAUTHENTICATED, lambda: report(fix, ()))
    wrong = (("authorization", "Bearer " + secrets.token_urlsafe(32)),)
    refused(grpc.StatusCode.UNAUTHENTICATED, lambda: report(fix, wrong))
    stale = auth + (("if-match", '"old"'),)
    refused(grpc.StatusCode.FAILED_PRECONDITION, lambda: report(fix, stale))
    missing = messages.Fix(**data)
    missing.ClearField("speed_kmph")
    refused(grpc.StatusCode.INVALID_ARGUMENT, lambda: report(missing))
    oversized = messages.Fix(**{**data, "device_id": "x" * 1025})
    refused(grpc.StatusCode.RESOURCE_EXHAUSTED, lambda: report(oversized))
    weak = messages.Fix(**{**data, "accuracy_m": 31})
    check(report(weak).result == receipt.ACCURACY, "Weak reading accepted")
    reply = report(fix)
    check(reply.result == receipt.ACCEPTED and reply.recorded_at_ms == start, "Bad receipt")
    exchange(start)
    time.sleep(0.26)  # Respect the shared four-fixes-per-second limit.
    spike = messages.Fix(**{**data, "recorded_at_ms": start + 1, "latitude": 27.8})
    next_fix = messages.Fix(**{**data, "recorded_at_ms": start + 2, "heading_degrees": 4.5})
    replies = list(stub.Track(iter([fix, spike, next_fix]), metadata=auth, timeout=4))
    check([(r.recorded_at_ms, r.result) for r in replies] == [
        (start, receipt.DUPLICATE), (start + 1, receipt.JUMP), (start + 2, receipt.ACCEPTED),
    ], "Incorrect stream order or missing final receipt")

    # The 8 KiB JSON limit must not truncate a stream of small messages.
    count = 8192 // next_fix.ByteSize() + 1
    retries = stub.Track((next_fix for _ in range(count)), metadata=auth, timeout=8)
    check([(r.recorded_at_ms, r.result) for r in retries] ==
          [(start + 2, receipt.DUPLICATE)] * count, "Long stream lost a receipt")

    pending = queue.Queue()
    pending.put(next_fix)
    stream = stub.Track(iter(pending.get, None), metadata=auth, timeout=20 if reload else 5)
    try:
        check(next(stream).result == receipt.DUPLICATE, "Stream retry changed a fix")
        if reload:
            exchange("reload")
            stamp = time.time_ns() // 1_000_000
            pending.put(messages.Fix(**{**data, "recorded_at_ms": stamp}))
            after = next(stream)
            check(after.recorded_at_ms == stamp and after.result == receipt.ACCEPTED,
                  "Track interrupted by certificate rotation")
        paired = (("authorization", "Bearer " + exchange("pair")),)
        pending.put(next_fix)
        refused(grpc.StatusCode.UNAUTHENTICATED, lambda: next(stream))
        refused(grpc.StatusCode.UNAUTHENTICATED, lambda: report(fix, paired))
    finally:
        pending.put(None)
        stream.cancel()


if __name__ == "__main__":
    source = Path(__file__).resolve().parents[1] / "backend/src"
    result = protoc.main(["protoc", f"-I{source}", "--python_out=.", "--grpc_python_out=.",
                          str(source / "telemetry.proto")])
    check(result == 0, "Cannot compile telemetry.proto")
    sys.path.insert(0, str(Path.cwd()))
    config = json.loads(input())
    tls = grpc.ssl_channel_credentials(Path("loopback.crt").read_bytes(),
                                       Path("worker.key").read_bytes(),
                                       Path("worker.crt").read_bytes())
    with grpc.secure_channel(f"localhost:{config['port']}", tls,
                             options=(("grpc.enable_http_proxy", 0),)) as channel:
        exercise(channel, config["token"], config["reload"])
