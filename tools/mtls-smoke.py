"""Run the compiled GPS worker through the deployment templates on loopback."""

import argparse
import contextlib
import datetime
import http.client
import json
import os
from pathlib import Path
import queue
import secrets
import selectors
import shutil
import signal
import socket
import ssl
import subprocess
import sys
import tempfile
import time


HOST = "127.0.0.1"
ROOT = Path(__file__).resolve().parents[1]


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def ports(count):
    with contextlib.ExitStack() as stack:
        sockets = [stack.enter_context(socket.socket()) for _ in range(count)]
        for sock in sockets:
            sock.bind((HOST, 0))
        return [sock.getsockname()[1] for sock in sockets]


def certificates():
    def issue(*args):
        subprocess.run(["openssl", *args], check=True, timeout=10, stderr=subprocess.DEVNULL)

    for name in ("server", "fleet", "worker", "untrusted"):
        extra = ["-x509", "-days", "1"]
        if name == "server":
            extra += ["-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost"]
        if name == "fleet":
            extra += ["-addext", "basicConstraints=critical,CA:TRUE"]
        if name == "untrusted":
            extra += ["-addext", "extendedKeyUsage=clientAuth"]
        if name == "worker":
            extra = []
        issue("req", "-new", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
              "-nodes", "-subj", f"/CN={name}", "-keyout", f"{name}.key", *extra,
              "-out", "worker.csr" if name == "worker" else f"{name}.pem")
    Path("client.ext").write_text("extendedKeyUsage=clientAuth\n")
    issue("x509", "-req", "-in", "worker.csr", "-CA", "fleet.pem", "-CAkey", "fleet.key",
          "-CAcreateserial", "-days", "1", "-extfile", "client.ext", "-out", "worker.pem")
    Path("fleet.key").unlink()


@contextlib.contextmanager
def process(binary, env, args=(), data=None):
    child = subprocess.Popen([binary, *args], env=env, stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        if data:
            child.stdin.write(data)
        child.stdin.close()
        yield child
    finally:
        child.terminate()
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
            raise
        child.stdout.close()
        if binary in (ROOT / "dist/aayo", ROOT / "dist/aayo-gps"):
            check(child.returncode == 0, f"{binary.name} did not shut down cleanly")


def ready(child, message):
    with selectors.DefaultSelector() as selector:
        selector.register(child.stdout, selectors.EVENT_READ)
        check(selector.select(15) and message in child.stdout.readline(), "Startup failed")


def worker_refused(config, env):
    result = subprocess.run([ROOT / "dist/aayo-gps"], env=env, input=json.dumps(config).encode(),
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=12)
    check(result.returncode == 1 and b"GPS worker startup failed" in result.stderr
          and not result.stdout, "Expected the GPS worker to refuse this configuration")


def client_context():
    client = ssl.create_default_context(cafile="server.pem")
    client.load_cert_chain("worker.pem", "worker.key")
    return client


def grpc_smoke(call, admin, ingest, renew=None):
    """Exercise the published schema from an independent, generated Python client."""
    import grpc
    from grpc_tools import protoc

    source = ROOT / "backend/src"
    result = protoc.main(["protoc", f"-I{source}", "--python_out=.", "--grpc_python_out=.",
                          str(source / "telemetry.proto")])
    check(result == 0, "Cannot compile telemetry.proto")
    sys.path.insert(0, str(Path.cwd()))
    import telemetry_pb2 as messages
    from telemetry_pb2_grpc import TelemetryStub

    def refused(code, action):
        try:
            action()
        except grpc.RpcError as error:
            check(error.code() == code, f"Expected {code}, got {error.code()}")
            return
        raise RuntimeError(f"Expected {code}, got success")

    call("/api/admin/vehicles", 201, {"id": "bus2", "name": "Test 2", "routeId": "B1"}, admin)
    _, unit = call("/api/admin/devices", 201, {"id": "gps2", "vehicleId": "bus2"}, admin)
    auth = (("authorization", "Bearer " + unit["token"]),)
    tls = grpc.ssl_channel_credentials(Path("server.pem").read_bytes(),
                                       Path("worker.key").read_bytes(),
                                       Path("worker.pem").read_bytes())
    with grpc.secure_channel(ingest.removeprefix("https://"), tls,
                             options=(("grpc.enable_http_proxy", 0),)) as channel:
        stub = TelemetryStub(channel)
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
        same = dict(deviceId="gps2", latitude=data["latitude"], longitude=data["longitude"],
                    speedKmph=0, headingDegrees=0, accuracyM=8.25,
                    recordedAt=datetime.datetime.fromtimestamp(start / 1000, datetime.timezone.utc)
                    .isoformat(timespec="milliseconds"))
        retry = call("/api/telemetry", 202, same, {"Authorization": auth[0][1]}, client_context())
        check(retry[1]["status"] == "duplicate", "JSON retry changed the latest reading")
        time.sleep(0.26)  # Respect the shared four-fixes-per-second limit.
        spike = messages.Fix(**{**data, "recorded_at_ms": start + 1, "latitude": 27.8})
        next_fix = messages.Fix(**{**data, "recorded_at_ms": start + 2, "heading_degrees": 4.5})
        replies = list(stub.Track(iter([fix, spike, next_fix]), metadata=auth, timeout=4))
        check([(r.recorded_at_ms, r.result) for r in replies] == [
            (start, receipt.DUPLICATE), (start + 1, receipt.JUMP), (start + 2, receipt.ACCEPTED),
        ], "Incorrect stream order or missing final receipt")

        # The JSON body cap must not end a long stream of individually small fixes.
        # Replay one committed point so this also checks idempotence through the proxy.
        count = 8192 // next_fix.ByteSize() + 1
        retries = stub.Track((next_fix for _ in range(count)), metadata=auth, timeout=8)
        check([(r.recorded_at_ms, r.result) for r in retries] ==
              [(start + 2, receipt.DUPLICATE)] * count, "Long stream lost a receipt")

        # Take over an existing stream after its first acknowledgement.
        pending = queue.Queue()
        pending.put(next_fix)
        stream = stub.Track(iter(pending.get, None), metadata=auth, timeout=20 if renew else 5)
        try:
            check(next(stream).result == receipt.DUPLICATE, "Stream retry changed a fix")
            if renew:
                # A long-running Track call stays with the draining worker.
                # Exercise both the old stream and the newly loaded GPS site.
                renew()
                call("/api/network", tls=client_context())
                stamp = time.time_ns() // 1_000_000
                pending.put(messages.Fix(**{**data, "recorded_at_ms": stamp}))
                after = next(stream)
                check(after.recorded_at_ms == stamp and after.result == receipt.ACCEPTED,
                      "Track interrupted by rider certificate rotation")
                print("Original GPS stream accepted a fresh fix after reload and rollback.")
            rows = call("/api/admin/fleet", headers=admin)[1]["devices"]
            revision = next(d["revision"] for d in rows if d["id"] == "gps2")
            headers = {**admin, "If-Match": f'"{revision}"'}
            code = call("/api/admin/devices/gps2/pair", 200, {}, headers)[1]["code"]
            phone = call("/api/sender/pair", 200, {"code": code})[1]
            pending.put(next_fix)
            refused(grpc.StatusCode.UNAUTHENTICATED, lambda: next(stream))
            paired = (("authorization", "Bearer " + phone["token"]),)
            refused(grpc.StatusCode.UNAUTHENTICATED, lambda: report(fix, paired))
            same["recordedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat(
                timespec="milliseconds")
            call("/api/telemetry", 202, same, {"Authorization": paired[0][1]})
        finally:
            pending.put(None)
            stream.cancel()
    print("gRPC passed: generated client, unary and streaming receipts, validation, "
          "JSON retries, mid-stream phone handover and hardware isolation.")


def nginx_gps(private, gps, rpc):
    template = (ROOT / "deploy/nginx.gps.conf").read_text()
    site = (template.replace("listen 8443 ssl", f"listen {HOST}:{private} ssl")
            .replace("gps.example.org", "localhost")
            .replace(f"{HOST}:3001", f"{HOST}:{gps}")
            .replace("/etc/nginx/aayo/gps-fullchain.pem", "server.pem")
            .replace("/etc/nginx/aayo/gps-privkey.pem", "server.key")
            .replace("/etc/nginx/aayo/fleet-ca.pem", "fleet.pem"))
    rpc_conf = ""
    if rpc:
        rpc_conf = (ROOT / "deploy/nginx.grpc.conf").read_text().replace(
            f"{HOST}:3002", f"{HOST}:{rpc}")
        check(f"grpc_pass grpc://{HOST}:{rpc};" in rpc_conf, "Unexpected nginx gRPC template")
    site = site.replace("# include /etc/nginx/aayo/nginx.grpc.conf;", rpc_conf)
    check(site.count("listen ") == 1 and f"listen {HOST}:{private} ssl" in site
          and f"server {HOST}:{gps};" in site and "ssl_verify_client on;" in site
          and "example.org" not in site and "/etc/nginx/" not in site
          and bool(rpc) == ("grpc_pass " in site), "Unexpected nginx GPS template")
    return site


def rider_proxy(public, app, fleet=""):
    binary = shutil.which("nginx")
    check(binary, "Install nginx on PATH for --nginx or --nginx-only")
    template = (ROOT / "deploy/nginx.conf").read_text()
    rider = (template.replace("listen 443 ssl", f"listen {HOST}:{public} ssl")
             .replace("transit.example.org", HOST)
             .replace(f"{HOST}:3000", f"{HOST}:{app}")
             .replace("/etc/nginx/aayo/fullchain.pem", "rider.pem")
             .replace("/etc/nginx/aayo/privkey.pem", "rider.key")
             .replace("/var/log/nginx/aayo.log", "access.log"))
    check(rider.count("listen ") == 1 and f"listen {HOST}:{public} ssl" in rider
          and "example.org" not in rider and f"server {HOST}:{app};" in rider
          and "/etc/nginx/" not in rider and "/var/log/" not in rider,
          "Unexpected nginx rider template")
    for ext in ("pem", "key"):
        shutil.copyfile(f"server.{ext}", f"rider.{ext}")
    Path("nginx.conf").write_text("""
daemon off;
worker_processes 1;
pid nginx.pid;
error_log stderr;
events { worker_connections 1024; }
http {
    client_body_temp_path body;
    proxy_temp_path proxy;
    fastcgi_temp_path fastcgi;
    scgi_temp_path scgi;
    uwsgi_temp_path uwsgi;
""" + rider + fleet + "}\n")
    args = nginx_args()
    subprocess.run([binary, "-t", *args], check=True, timeout=5, stderr=subprocess.DEVNULL)
    return process(binary, {"HOME": str(Path.cwd())}, args)


def nginx_args():
    return ["-p", str(Path.cwd()), "-e", "stderr", "-c", "nginx.conf"]


def rotate_certificate(rider, port):
    # Leave Caddy's key and the system trust store untouched. Accept either
    # local certificate while the previous nginx worker drains connections.
    subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt",
                    "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1",
                    "-subj", "/CN=renewed", "-addext", f"subjectAltName=IP:{HOST}",
                    "-keyout", "renewed.key", "-out", "renewed.pem"],
                   check=True, timeout=10, stderr=subprocess.DEVNULL)
    context = ssl.create_default_context(cafile="server.pem")
    context.load_verify_locations(cafile="renewed.pem")
    for name in ("renewed", "server"):
        for ext in ("pem", "key"):
            # Recent nginx can inherit unchanged SSL objects across a reload.
            # Give each file a new inode even on two renewals in the same second.
            shutil.copyfile(f"{name}.{ext}", f"next.{ext}")
            os.replace(f"next.{ext}", f"rider.{ext}")
        expected = ssl.PEM_cert_to_DER_cert(Path("rider.pem").read_text())
        subprocess.run([shutil.which("nginx"), "-t", *nginx_args()],
                       check=True, timeout=5, stderr=subprocess.DEVNULL)
        rider.send_signal(signal.SIGHUP)
        deadline = time.monotonic() + 5
        observed = None
        while True:
            check(time.monotonic() < deadline and rider.poll() is None, "nginx reload failed")
            with contextlib.closing(http.client.HTTPSConnection(
                    HOST, port, context=context, timeout=4)) as conn:
                conn.request("GET", "/api/live")
                cert = conn.sock.getpeercert(binary_form=True)
                reply = conn.getresponse()
                check(reply.status == 200 and "vehicles" in json.loads(reply.read()),
                      "Rider poll failed during reload")
                # Both workers can accept new connections briefly. Do not
                # begin the rollback on the first hit from the new worker.
                if cert != expected:
                    observed = None
                elif observed is None:
                    observed = time.monotonic()
                elif time.monotonic() - observed >= 0.25:
                    break
            time.sleep(0.02)
    context.set_alpn_protocols(["h2"])
    with socket.create_connection((HOST, port), timeout=4) as sock:
        with context.wrap_socket(sock, server_hostname=HOST) as tls:
            check(tls.selected_alpn_protocol() == "h2", "HTTP/2 negotiation failed")


def caddy_proxy(origin, ingest, app, gps, rpc, nginx):
    caddy = shutil.which("caddy")
    check(caddy, "Install Caddy on PATH")
    # Keep Caddy's state in the disposable folder. No admin API, ACME, public
    # listener or changes to system trust. Only substitute addresses and keys.
    site = (ROOT / "deploy/Caddyfile").read_text().replace(
        "transit.example.org {", f"{origin} {{\n bind {HOST}\n tls server.pem server.key"
    ).replace(f"{HOST}:3000", f"{HOST}:{app}")
    fleet = (ROOT / "deploy/Caddyfile.gps").read_text().replace(
        "gps.example.org {", f"{ingest} {{\n bind {HOST}"
    ).replace("tls {", "tls server.pem server.key {").replace(
        "/etc/caddy/fleet-ca.pem", "fleet.pem"
    ).replace(f"{HOST}:3001", f"{HOST}:{gps}")
    if rpc:
        fleet = fleet.replace("# import Caddyfile.grpc", "import Caddyfile.grpc")
        snippet = (ROOT / "deploy/Caddyfile.grpc").read_text()
        Path("Caddyfile.grpc").write_text(snippet.replace(f"{HOST}:3002", f"{HOST}:{rpc}"))
    check(all(f"bind {HOST}" in block and "example.org" not in block for block in (site, fleet)),
          "Unexpected proxy template")
    Path("Caddyfile").write_text("{\n admin off\n auto_https off\n persist_config off\n}\n"
                                  + ("" if nginx else site) + fleet)
    return process(caddy, {"HOME": str(Path.cwd()), "GOMAXPROCS": "2"},
                   ["run", "--config", "Caddyfile"])


@contextlib.contextmanager
def staging(use_grpc=False, nginx=False, nginx_only=False):
    check(shutil.which("openssl"), "Install OpenSSL on PATH")
    nginx = nginx or nginx_only
    app, gps, public, private, rpc = ports(5)
    if not use_grpc:
        rpc = None
    origin = f"https://{HOST}:{public}"
    ingest = f"https://localhost:{private}"
    certificates()
    plain = ssl.create_default_context(cafile="server.pem")
    client = client_context()
    untrusted = ssl.create_default_context(cafile="server.pem")
    untrusted.load_cert_chain("untrusted.pem", "untrusted.key")

    def call(path, status=200, body=None, headers=None, tls=None):
        conn = (http.client.HTTPSConnection("localhost", private, context=tls, timeout=4)
                if tls else http.client.HTTPSConnection(HOST, public, context=plain, timeout=4))
        with contextlib.closing(conn):
            conn.request("POST" if body is not None else "GET", path,
                         json.dumps(body) if body is not None else None,
                         {"Content-Type": "application/json", "Origin": origin, **(headers or {})})
            reply = conn.getresponse()
            payload = reply.read()
            check(reply.status == status, f"{path}: expected {status}, got {reply.status}")
            return reply.headers, json.loads(payload) if status != 404 else None

    password = secrets.token_urlsafe(32)
    env = dict(HOST=HOST, PORT=str(app), GPS_MTLS_PORT=str(gps), APP_ORIGIN=origin,
               ADMIN_PASSWORD=password, WEB_ROOT=str(ROOT / "frontend/dist"), DB_PATH="test.sqlite")
    if use_grpc:
        env["GPS_GRPC_PORT"] = str(rpc)
    with contextlib.ExitStack() as stack:
        api = stack.enter_context(process(ROOT / "dist/aayo", env))
        ready(api, f"live GPS · {origin}".encode())
        if nginx_only:
            fleet = nginx_gps(private, gps, rpc)
            proxy = rider = stack.enter_context(rider_proxy(public, app, fleet))
        else:
            proxy = stack.enter_context(caddy_proxy(origin, ingest, app, gps, rpc, nginx))
            rider = stack.enter_context(rider_proxy(public, app)) if nginx else proxy
        deadline = time.monotonic() + 5
        while True:
            check(proxy.poll() is None and rider.poll() is None and time.monotonic() < deadline,
                  "Proxy startup failed")
            try:
                check(call("/healthz")[1]["mode"] == "live", "Wrong service")
                check(call("/api/network", tls=client)[1]["pairingOnly"], "GPS policy missing")
                break
            except ConnectionRefusedError:
                time.sleep(0.05)
        # Verify TLS before sending any operator or device credentials.
        for invalid in (plain, untrusted):
            if nginx_only:
                # nginx maps its certificate errors 495/496 to HTTP 403.
                with contextlib.closing(http.client.HTTPSConnection(
                        "localhost", private, context=invalid, timeout=4)) as conn:
                    conn.request("GET", "/api/network")
                    check(conn.getresponse().status == 403, "Unverified GPS client admitted")
                continue
            try:
                call("/api/network", tls=invalid)
            except (ssl.SSLError, ConnectionResetError):
                continue
            raise RuntimeError("GPS site did not require a trusted client certificate")
        network = call("/api/network", tls=client)[1]
        check(network["pairingOnly"] and network == call("/api/network")[1], "Wrong catalogue")
        call("/api/admin/fleet", 404, tls=client)
        call("/api/telemetry", 404, tls=client)
        call("/api/telemetry", 401, {}, tls=client)
        if nginx_only:
            call("/api/network", 404, {}, tls=client)
            call("/aayo.gps.v1.Telemetry/Track", 404, {}, tls=client)
            call("/aayo.gps.v1.Telemetry/Track", 404, {"test": True})
            logged = Path("access.log").stat().st_size
            with contextlib.closing(http.client.HTTPSConnection(
                    "localhost", private, context=client, timeout=4)) as conn:
                conn.request("POST", "/api/telemetry", b"x" * 8193)
                check(conn.getresponse().status == 413, "Missing GPS JSON request limit")
            call("/api/network", tls=client)
            check(Path("access.log").stat().st_size == logged, "GPS requests in the rider log")
        session, _ = call("/api/session", body={"username": "admin", "password": password})
        check("Secure" in session["Set-Cookie"] and "HttpOnly" in session["Set-Cookie"],
              "Insecure session cookie")
        admin = {"Cookie": session["Set-Cookie"].split(";")[0]}
        if nginx:
            with contextlib.closing(http.client.HTTPSConnection(HOST, public, context=plain,
                                                                timeout=4)) as conn:
                conn.request("POST", "/api/telemetry", b"x" * 8193)
                check(conn.getresponse().status == 413, "Missing rider request limit")
            headers, _ = call("/api/live?check=private")
            check(headers.get("Cache-Control") == "no-store" and
                  headers.get("Referrer-Policy") == "no-referrer" and
                  headers.get("Content-Security-Policy"), "Missing privacy headers")
        rotated = False

        def renew():
            nonlocal rotated
            rotate_certificate(rider, public)
            rotated = True

        yield call, admin, network, ingest, renew if nginx else None
        if nginx:
            if not rotated:
                renew()
            call("/api/admin/fleet", headers=admin)
            call("/api/network", tls=client)
            entries = Path("access.log").read_text().splitlines()
            check(entries and all(len(line.split()) == 3 and
                                  all(field.replace(".", "", 1).isdigit() for field in line.split())
                                  for line in entries), "Unexpected rider log fields")
            print("nginx passed: body limit, privacy headers, timing logs, certificate rotation, "
                  "rollback, HTTP/2 negotiation and session continuity.")


def smoke(use_grpc, nginx=False, nginx_only=False):
    with staging(use_grpc, nginx, nginx_only) as (call, admin, network, ingest, renew):
        call("/api/admin/vehicles", 201, {"id": "bus1", "name": "Test 1", "routeId": "B1"}, admin)
        _, unit = call("/api/admin/devices", 201, {"id": "gps1", "vehicleId": "bus1"}, admin)
        auth = {"Authorization": "Bearer " + unit["token"]}
        fix = dict(deviceId="gps1", latitude=27.70615, longitude=85.31622, speedKmph=17,
                   headingDegrees=175,
                   recordedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds"))
        call("/api/telemetry", 401, fix, auth)
        wrong = {"Authorization": "Bearer " + secrets.token_urlsafe(32)}
        call("/api/telemetry", 401, fix, wrong, tls=client_context())
        call("/api/sender/verify", 403, {"deviceId": "gps1"}, auth)
        config = dict(origin=ingest, version=network["version"],
                      devices=[dict(deviceId="gps1", routeId="B1", token=unit["token"])])
        keys = dict(GPS_CERT="worker.pem", GPS_KEY="worker.key", GPS_CA="server.pem")
        worker_refused(config, {"GPS_TRANSPORT": "grpc"})
        if not use_grpc:
            # This site accepts JSON with exactly these credentials. A worker
            # configured for gRPC must fail here instead of changing transports.
            worker_refused(config, {**keys, "GPS_TRANSPORT": "grpc"})
        with process(ROOT / "dist/aayo-gps", keys, data=json.dumps(config).encode()) as worker:
            ready(worker, b"Reporting: 1 devices")
            rows = call("/api/live")[1]["vehicles"]
            check(len(rows) == 1 and rows[0]["id"] == "bus1", "Missing worker report")
        print("mTLS passed: public token refusal, fleet certificate and token required, "
              "compiled worker report visible to riders.")
        if use_grpc:
            keys["GPS_TRANSPORT"] = "grpc"
            # Switch to a new identity so the worker may send its initial fix immediately.
            call("/api/admin/vehicles", 201, {"id": "bus3", "name": "Test 3", "routeId": "B1"}, admin)
            unit = call("/api/admin/devices", 201, {"id": "gps3", "vehicleId": "bus3"}, admin)[1]
            config["devices"] = [dict(deviceId="gps3", routeId="B1", token=unit["token"])]
            with process(ROOT / "dist/aayo-gps", keys, data=json.dumps(config).encode()) as worker:
                ready(worker, b"Reporting: 1 devices")
                rows = call("/api/live")[1]["vehicles"]
                check(any(r["id"] == "bus3" for r in rows), "Missing gRPC worker report")
            grpc_smoke(call, admin, ingest, renew if nginx_only else None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--grpc", action="store_true", help="also check gRPC with grpcio-tools")
    proxies = parser.add_mutually_exclusive_group()
    proxies.add_argument("--nginx", action="store_true", help="nginx for riders, Caddy for GPS")
    proxies.add_argument("--nginx-only", action="store_true", help="nginx for riders and GPS")
    args = parser.parse_args()
    os.umask(0o077)
    parent = ROOT / ".artifacts" / "mtls" / datetime.date.today().isoformat()
    parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent) as work, contextlib.chdir(work):
        smoke(args.grpc, args.nginx, args.nginx_only)
