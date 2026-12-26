"""Run the compiled GPS worker through both deployment templates on loopback."""

import contextlib
import datetime
import http.client
import json
import os
from pathlib import Path
import secrets
import selectors
import shutil
import socket
import ssl
import subprocess
import tempfile
import time


HOST = "127.0.0.1"
ROOT = Path(__file__).resolve().parents[1]


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def ports():
    with contextlib.ExitStack() as stack:
        sockets = [stack.enter_context(socket.socket()) for _ in range(4)]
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


def ready(child, message):
    with selectors.DefaultSelector() as selector:
        selector.register(child.stdout, selectors.EVENT_READ)
        check(selector.select(15) and message in child.stdout.readline(), "Startup failed")


@contextlib.contextmanager
def staging():
    caddy = shutil.which("caddy")
    check(caddy and shutil.which("openssl"), "Install Caddy and OpenSSL on PATH")
    app, gps, public, private = ports()
    origin = f"https://{HOST}:{public}"
    ingest = f"https://localhost:{private}"
    certificates()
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
    check(all(f"bind {HOST}" in block and "example.org" not in block for block in (site, fleet)),
          "Unexpected proxy template")
    Path("Caddyfile").write_text("{\n admin off\n auto_https off\n persist_config off\n}\n" + site + fleet)
    plain = ssl.create_default_context(cafile="server.pem")
    client = ssl.create_default_context(cafile="server.pem")
    client.load_cert_chain("worker.pem", "worker.key")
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
    with contextlib.ExitStack() as stack:
        api = stack.enter_context(process(ROOT / "dist/aayo", env))
        ready(api, f"live GPS · {origin}".encode())
        proxy = stack.enter_context(process(caddy, {"HOME": str(Path.cwd()), "GOMAXPROCS": "2"},
                                            ["run", "--config", "Caddyfile"]))
        deadline = time.monotonic() + 5
        while True:
            check(proxy.poll() is None and time.monotonic() < deadline, "Caddy startup failed")
            try:
                check(call("/healthz")[1]["mode"] == "live", "Wrong service")
                break
            except ConnectionRefusedError:
                time.sleep(0.05)
        # Verify TLS before sending any operator or device credentials.
        for invalid in (plain, untrusted):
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
        session, _ = call("/api/session", body={"username": "admin", "password": password})
        admin = {"Cookie": session["Set-Cookie"].split(";")[0]}
        yield call, admin, network, ingest


def smoke():
    with staging() as (call, admin, network, ingest):
        call("/api/admin/vehicles", 201, {"id": "bus1", "name": "Test 1", "routeId": "B1"}, admin)
        _, unit = call("/api/admin/devices", 201, {"id": "gps1", "vehicleId": "bus1"}, admin)
        auth = {"Authorization": "Bearer " + unit["token"]}
        fix = dict(deviceId="gps1", latitude=27.70615, longitude=85.31622, speedKmph=17,
                   headingDegrees=175,
                   recordedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds"))
        call("/api/telemetry", 401, fix, auth)
        call("/api/sender/verify", 403, {"deviceId": "gps1"}, auth)
        config = dict(origin=ingest, version=network["version"],
                      devices=[dict(deviceId="gps1", routeId="B1", token=unit["token"])])
        keys = dict(GPS_CERT="worker.pem", GPS_KEY="worker.key", GPS_CA="server.pem")
        with process(ROOT / "dist/aayo-gps", keys, data=json.dumps(config).encode()) as worker:
            ready(worker, b"Reporting: 1 devices")
            rows = call("/api/live")[1]["vehicles"]
            check(len(rows) == 1 and rows[0]["id"] == "bus1", "Missing worker report")
        print("mTLS passed: public token refusal, fleet certificate and token required, "
              "compiled worker report visible to riders.")


if __name__ == "__main__":
    os.umask(0o077)
    parent = ROOT / ".artifacts" / "mtls" / datetime.date.today().isoformat()
    parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent) as work, contextlib.chdir(work):
        smoke()
