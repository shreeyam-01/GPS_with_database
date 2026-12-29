# Run Aayo on Linux

This guide is for authorized operators. Get [written permission](../LICENSE)
to run a service and approval from the fleet operator to publish its
positions. For private evaluation, use the [local simulation](simulation.md)
or the [rehearsal](simulation.md#rehearse-the-compiled-live-server).

Use one live server on a systemd host with local persistent storage.
Use **[one nginx service](#nginx-for-both-sites)** with a [public rider site](#nginx-for-riders)
and, for managed trackers, a [separate certificate-protected GPS site](#nginx-for-both-sites).
[Caddy can also serve both sites](#caddy-for-both-sites) when the host
needs automatic certificates. Choose one owner of TCP 443. Forward the
rider site only to `127.0.0.1:3000`. Keep that port private.
Never proxy the demo or share its database with live mode.
SQLite and process-local sessions make this a single-host deployment with
downtime on restart. It provides no automatic failover.

## Build and stage a release

On matching Linux architecture, use Bun 1.5.0 from a trusted checkout. Run
the build and smoke test as an unprivileged user without production secrets:

```sh
bun install --frozen-lockfile
bun run build
bun run build:server
bun run smoke:live
bun run rehearse
```

The [rehearsal](simulation.md#rehearse-the-compiled-live-server) takes about
a minute. It uses its own live server, temporary databases and 530 synthetic
senders on loopback. No host configuration or physical GPS is required.
For a longer pre-deployment check, [`bun run rehearse --full`](simulation.md#follow-every-vehicle-to-both-terminals)
follows each vehicle for at least one round trip over 193 minutes on the current pilot.

Install both outputs from the same build. The compiled server needs the web
files at startup. On the host, from the project root, choose a fresh release
name each time:

```sh
release=/opt/aayo/releases/001
sudo install -d -m 0755 /opt/aayo/releases
sudo mkdir -m 0755 "$release"
sudo install -m 0755 dist/aayo "$release/aayo"
sudo cp -R frontend/dist "$release/web"
sudo chmod -R u=rwX,go=rX "$release/web"
```

## First installation

Use a dedicated host. Point the selected DNS names at the host and plan
certificate issuance and renewal before enabling the proxy. Keep
administrative access restricted. Enable NTP and check `timedatectl status`;
sync tracker clocks too. Fixes over 90 seconds old or over 10 seconds ahead
are rejected.

```sh
sudo useradd --system --user-group --home-dir /var/lib/aayo --no-create-home --shell /usr/sbin/nologin aayo
sudo ln -s "$release" /opt/aayo/current
sudo install -d -o root -g aayo -m 0750 /etc/aayo
sudo install -o root -g root -m 0600 .env.example /etc/aayo/aayo.env
sudoedit /etc/aayo/aayo.env
```

- Set `APP_ORIGIN` to the exact browser HTTPS origin with no path. Keep
  `HOST=127.0.0.1` even on systems without systemd IP filtering.
- Use a password manager to generate a unique `ADMIN_PASSWORD` (for example,
  48 random alphanumeric characters). The mandatory environment file is read
  by systemd; the running process receives the secret. Keep the account
  dedicated. Never put secrets in the unit, shell history, URLs or source.
- Without `NETWORK_PATH`, even live mode uses the [illustrative pilot](network.md).
  Before serving riders, verify routes, stops, rights and IDs with the operator.
  Install the approved catalogue with `sudo install -o root -g aayo -m 0640 network.json /etc/aayo/network.json`
  and uncomment `NETWORK_PATH=/etc/aayo/network.json`. Restart to apply
  changes without rebuilding. Check `/api/network` and existing assignments.

```sh
sudo install -m 0644 deploy/aayo.service /etc/systemd/system/aayo.service
sudo systemd-analyze verify /etc/systemd/system/aayo.service
sudo systemctl daemon-reload
sudo systemctl enable --now aayo
curl -fsS http://127.0.0.1:3000/healthz
```

Systemd creates `/var/lib/aayo` with mode `0700`. Keep the SQLite database
and its sidecars there. Expect `{"status":"ok","mode":"live"}` before
opening the proxy.

### nginx for riders

Use nginx 1.25.1+ with TLS and HTTP/2 support (tested with 1.28.3).
At 24,000 reads/s the [matched proxy trial](benchmarks/iterations.md#rider-https)
saved about 1.45 CPU cores across the proxies by changing rider HTTPS
alone. The rider site must never forward to a hardware port.

1. On a dedicated nginx host, remove any conflicting default HTTPS site.
   Include [deploy/nginx.conf](../deploy/nginx.conf) **inside `http`**,
   for example as `/etc/nginx/conf.d/aayo.conf`. Replace both occurrences
   of `transit.example.org` with the hostname from `APP_ORIGIN`. The example
   listens on IPv4. Add an equivalent IPv6 listener before publishing AAAA.
2. Use the host's certificate manager to provision the full chain and
   private key paths in the example. Keep the key readable only by the
   privileged master process. On renewal, replace both files using new
   inodes, run `nginx -t`, reload gracefully and check the certificate
   actually served after old workers drain. Recent nginx can inherit SSL
   objects when the file identity and modification time look unchanged.
   Automate renewal and alert on expiry and renewal failures. Use DNS
   validation or a dedicated challenge endpoint. The snippet serves HTTPS
   only; keep credentials and location queries off plain HTTP.
3. Keep `/var/log/nginx/aayo.log` restricted and rotated. It contains only
   status, duration and body size. Per-site error logging is disabled because
   nginx can include private URLs in errors. Monitor upstream health and
   5xx rates separately. Review global logs and any inherited directives.
   Do not enable shared proxy caching, request tracing or body logging.
   Set worker file and connection limits for clients **and** upstream sockets.

```sh
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
curl -fsS --http2 https://transit.example.org/healthz
```

### nginx for both sites

Use one nginx installation and two separate TLS listeners. The rider
site owns **443**. The optional hardware site owns **8443** and requires
a fleet client certificate, including for the network catalogue. Check
that the carrier allows the GPS port and use `https://gps.example.org:8443`
in the device configuration. Restrict that listener to the fleet. If the
carrier requires 443, use separate IP addresses with explicit binds or
the [Caddy-only setup](#caddy-for-both-sites).

1. Follow the [fleet trust and token setup](#mutual-tls-for-gps-hardware).
   Include [nginx.gps.conf](../deploy/nginx.gps.conf) in `http` alongside
   the rider file. Replace both GPS hostnames. Provision and renew the
   GPS server chain and key separately. Put the fleet trust bundle at
   `/etc/nginx/aayo/fleet-ca.pem`. Keep `ssl_verify_client on`.
2. For JSON only, leave the optional include commented. For native streams
   [enable gRPC](#enable-grpc-for-trackers). Size the nginx worker connection
   and file limits for clients **plus one upstream socket per active gRPC
   stream**, even when a single gateway carries many trackers. Allow file
   descriptors for those sockets in the Aayo service too. For example,
   10,000 independent tracking devices require at least 20,000 nginx
   connections across workers and 10,000 Aayo sockets **before** allowing
   for riders, idle pools, logs or reconnects. Check `worker_connections`
   per worker and `LimitNOFILE` for both services. Check the limits of the
   running processes after restarting them.
3. Run `nginx -t` before every reload. Check that an untrusted or absent
   GPS certificate receives 403, that a valid certificate without a token
   cannot submit a reading, and that the public site rejects hardware tokens.

Monitor draining workers after reloads: long-lived streams can keep them
alive, still using the old trust bundle. Test `worker_shutdown_timeout`
in the nginx main context and stagger retries before imposing a drain
deadline. Disable a lost tracker's assignment immediately, including
when its old stream is still connected.

First validate privately with `bun run smoke:mtls --nginx-only` and
`bun run smoke:grpc --nginx-only` using the [test prerequisites](#enable-grpc-for-trackers).
Both exercise the rider and GPS templates on temporary loopback ports.
Repeat with the actual certificates on staging. Check `/admin`, paired
phones, live positions, offline downloads, certificate rotation and reload
during polling. To roll back, restore the previous configuration and
certificate paths, validate, then reload. When changing proxy software,
release the old listener first and keep GPS reporting available separately.

**Existing split installations:** `--nginx` keeps Caddy on GPS and uses
nginx only for riders. To keep that layout on one IP, use `auto_https off`
in a dedicated Caddyfile, `https://gps.example.org:8443` in
[Caddyfile.gps](../deploy/Caddyfile.gps) and explicit server certificate
and key paths on its `tls` directive. Retain `client_auth` and the fleet
CA. Leave the nginx hardware site disabled while Caddy owns that port.

### Caddy for both sites

Reserve TCP 80 and 443 for Caddy 2.10+ installed as a systemd service.
Merge [deploy/Caddyfile](../deploy/Caddyfile) into the host configuration,
replacing `transit.example.org` with your hostname:

```sh
sudoedit /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
curl -fsS https://transit.example.org/healthz
```

Use your hostname for the last check. Confirm the same live response,
load `/`, sign in at `/admin` and verify an authorized [tracker](tracker.md)
can report. Locations are public; obtain authorization before sharing.

## Mutual TLS for GPS hardware

For a managed fleet, use **a client certificate plus a different bearer
token for each device**. The GPS proxy admits clients signed by the fleet CA.
Aayo checks the token against the enabled device and its current
assignment on every report. A gateway can send for several devices with
one certificate, each with its own token. The certificate grants access
to the fleet endpoint; it is not bound to a particular `deviceId`.

| Client | HTTPS site | Accepted credential for `POST /api/telemetry` |
| --- | --- | --- |
| Installed tracker or authorized gateway | `gps.example.org` | Fleet client certificate **and** device token |
| [Foreground phone](tracker.md) | `transit.example.org` | Temporary sender token from a one-use pairing code |
| Rider | `transit.example.org` | Public reading requires no credentials and grants no reporting access |

The following is opt-in. Without `GPS_MTLS_PORT` the main listener
continues to accept both kinds of tokens over the usual HTTPS site.
**Adding the GPS hostname alone leaves that behavior in place.**

1. Give the GPS hostname its own DNS entry pointing to the GPS listener. Terminate
   client TLS there. Keep this hostname out of the static asset CDN.
   Use a dedicated fleet CA. Install only the public trust bundle as
   `/etc/nginx/aayo/fleet-ca.pem` or `/etc/caddy/fleet-ca.pem`, readable
   by the proxy and writable only by administrators. Keep the signing
   key offline. Issue a separate
   client-auth certificate per tracker or approved gateway. Generate and
   store the private key on the device, ideally in a secure element.
2. Configure the [nginx GPS listener](#nginx-for-both-sites) or add
   [Caddyfile.gps](../deploy/Caddyfile.gps) alongside Caddy's
   [public site](../deploy/Caddyfile). Replace the example hostnames. The GPS
   base site requires a verified certificate and forwards `GET /api/network`
   and `POST /api/telemetry` to **127.0.0.1:3001**. The public site continues
   to forward to **127.0.0.1:3000**. Validate the combined configuration
   and check the CA file permissions before cutover.
3. Pause reporting, set `GPS_MTLS_PORT=3001` in `/etc/aayo/aayo.env`,
   restart Aayo and reload the proxy. Keep `APP_ORIGIN` on the **rider**
   HTTPS site. Only the authenticated GPS site may forward to the hardware port.
   Both upstreams are plain HTTP inside the dedicated host. Treat local
   processes as trusted, keep both ports off the network and never run
   untrusted workloads there. Aayo uses the listener to select the token
   policy. It ignores client identity headers.
4. On private staging, verify the GPS hostname requires a certificate,
   rejects a missing token with 401, and accepts a [valid fix](devices.md#send-a-gps-fix)
   with 202. The same hardware token must receive 401 on the rider
   hostname, where `/tracker` should offer only pairing. Use a different
   device to test a phone: claiming a code retires that device's hardware
   token. Resume reporting gradually and check timestamps in `/admin`.
5. Track certificate expiry and rehearse renewal on the device. For a
   lost unit, disable its assignment immediately, rotate its token and
   revoke or remove trust in the certificate using the fleet PKI. The
   example checks chains and expiry; it has no online revocation service.
   Plan for existing connections and any shared gateway credentials when
   changing trust. Do not switch to unauthenticated HTTP on a TLS error.

**Local rehearsal:** with Bun 1.5.0, OpenSSL 3 and the selected proxy on
`PATH`, run `bun run build:all` and `bun run smoke:mtls --nginx-only`.
Omit the flag for Caddy. The [test](../tools/mtls-smoke.ts) uses disposable certificates,
both proxy templates, a temporary database and the compiled worker. It
binds only to loopback. No fleet certificates or DNS changes are needed.

### Enable gRPC for trackers

For native devices that keep a connection open, enable the
[streaming API](devices.md#grpc-for-a-native-tracker) alongside JSON.
Use the same fleet trust bundle, GPS hostname and per-device credentials.
Browsers, accounts, the operator portal and the rider feed need no change.

1. Complete the two-site setup above. In the live service environment
   set both `GPS_MTLS_PORT=3001` and `GPS_GRPC_PORT=3002`. All three
   application ports must be different. Only the TLS proxies should have
   network access from outside the host.
2. For nginx, copy [nginx.grpc.conf](../deploy/nginx.grpc.conf) to
   `/etc/nginx/aayo/` and uncomment its include in the
   [GPS site](../deploy/nginx.gps.conf). For Caddy, copy
   [Caddyfile.grpc](../deploy/Caddyfile.grpc) next to the
   [GPS site](../deploy/Caddyfile.gps) and uncomment `import Caddyfile.grpc`.
   Keep both snippets out of the rider site. The GPS site verifies
   the client certificate, then forwards `Report` and `Track` over
   cleartext HTTP/2 (`h2c`) to `127.0.0.1:3002`. This upstream trusts
   local processes. Never expose it directly or proxy it through the CDN.
3. Validate the proxy configuration. Restart the service and reload the
   proxy during a planned reporting pause. Verify both JSON and gRPC
   in staging. The JSON request limit applies to each POST. The gRPC
   listener caps each message at 1 KiB and closes idle streams after 45 s.
   A whole-stream 8 KiB proxy limit would cut off a healthy vehicle
   partway through its shift.
4. Issue separate credentials to a small test fleet and monitor accepted
   capture times, reconnects, memory and rejection rates. Rotate one
   token during a stream: the next fix must fail. To return to JSON,
   reconfigure devices for the GPS HTTPS endpoint, disable the gRPC snippet,
   reload the proxy and unset only `GPS_GRPC_PORT` before restarting Aayo.
   Keep `GPS_MTLS_PORT` enabled to retain certificate enforcement.

For a local rehearsal, install `grpcio-tools==1.86.1` in an isolated Python
environment with nginx (HTTP/2 and gRPC support) and OpenSSL on `PATH`.
After the web, server and worker builds run `bun run smoke:grpc --nginx-only`.
Omit the flag for Caddy. With `uv` the nginx command is:

```sh
uv run --no-project --with grpcio-tools==1.86.1 bun run smoke:grpc --nginx-only
```

This includes the original HTTPS checks, a compiled gRPC sender and
an [independent Python client](../tools/grpc-interop.py). It generates its
own bindings from `telemetry.proto` so a shared mistake in the Bun worker
and server cannot mask a wire-format error. It checks replies, cross-protocol
retries and an active stream losing authorization when a phone takes over.
On nginx alone, that same stream must also acknowledge a fresh fix after
the rider certificate changes and rolls back.

**Restarts:** the listener allows 100 ms for in-flight calls to finish
before disconnecting existing streams. Treat a missing receipt as uncertain
delivery. On reconnection, [retry only the latest valid reading](devices.md#grpc-for-a-native-tracker)
with the same timestamp and values. Stagger reconnects. Independently
monitor the age of the last accepted reading for each assigned tracker.

## Caching public assets

Use an edge cache only if it meets your privacy and operating requirements.
For [Cloudflare or another CDN](capacity.md#hosting-assumptions), start with
shared caching disabled. Keep the managed GPS site on its separate mTLS
listener. If the rider hostname terminates TLS at a provider, that provider
can see rider requests, including private ones. Review logging, retention,
access controls and origin certificate verification before enabling it.

1. Allow shared caching only for successful public `GET` and `HEAD`
   responses for fingerprinted `/assets/` files with the origin's
   `public, immutable` policy. Bypass authorization, cookies that affect
   responses, `Set-Cookie`, errors and redirects. Keep account, operator,
   telemetry and all other `/api/` traffic out of the cache. Preserve the
   feed headers and never override `no-store`.
2. Keep URLs on the rider origin. Serve the original decoded content,
   correct MIME types and matching encodings. Disable script and HTML
   rewrites. Revalidate the offline manifest and worker. Keep previous
   hashed assets available during rollouts so an open tab can load them.
3. On staging, compare origin byte counts for a first visit and a repeat
   after clearing the browser cache. Confirm a new GPS fix and a withdrawal
   reach the next eligible poll. Save a trip and the map, disconnect and
   open the saved trip in a fresh tab. Repeat across a release.
4. Measure the fraction of **immutable bytes** served by the edge,
   including cold releases. Compare it with the [minimum for your link](benchmarks/iterations.md#budget-for-a-restart).
   Use the lower uncached target if that hit rate cannot be sustained.

The [two-nginx trial](benchmarks/iterations.md#an-empty-nginx-cache)
places the asset cache on the guest side of a simulated bottleneck. For
the same egress saving on a host, the cache must serve hits from outside
the host's constrained link. A disk cache on that host cannot do this.
Check guest tail latency too. An apparent hit can include time spent
[waiting for another request to populate the cache](benchmarks/iterations.md#waiting-for-a-cache-fill).
An aggressive timeout may send multiple fills over the same constrained link.

## Routine operations

- Probe HTTPS `/healthz` for HTTP 200 and both JSON values. It checks the
  database mode and [location cleanup](maintenance.md). Monitor writes and
  [GPS freshness](devices.md#read-the-dashboard) separately. Alert on stale
  expected vehicles, high latency, 5xx responses, restarts, certificate
  expiry, disk or WAL growth and missed backups.
- Check outbound traffic with the expected [rider and device counts](capacity.md).
  Preserve `Aayo-Base`, `Aayo-Full` and `Aayo-Delta` on requests and `Aayo-Cursor` on
  responses. With an active fleet, verify a visible rider gets a full
  `/api/live` response followed by smaller updates. Respect `no-store`
  on live data. Fingerprinted assets can be cached independently. Repeat the
  [local proxy trial](capacity.md#reproduce-the-experiment) before changing
  the proxy or feed version. Measure sustainable egress and sync latency
  on the actual host before committing to a rider count.
- Track [open connections](capacity.md#separate-http2-connections) separately
  from requests per second. Allow file descriptors and memory for each proxy,
  listen queues, upstream sockets and reconnects. Test a rolling browser
  refresh and a fleet edit. A mass return to full snapshots can saturate
  the [outbound link](capacity.md#from-a-refresh-to-a-link-budget) even
  when sustained CPU and median latency are low. Test arrivals with a cold
  browser cache as well as returning devices. The [recovery trial](capacity.md#fleet-edits-during-guest-arrivals)
  combines both cases and supports [local egress limits](capacity.md#limiting-outbound-traffic).
  Budget for [offline downloads](capacity.md#saving-the-map-offline)
  separately. Measure [cache hits](capacity.md#serving-immutable-assets-elsewhere)
  for fingerprinted files in bytes. Repeat with a cold cache after a
  release. Limit any long-lived shared cache to the public immutable
  files under `/assets/` and retain previous hashes.
- Public riders can browse without accounts. The [current session
  store](../backend/src/auth.ts) evicts the oldest session when a sign-in
  would exceed 4,096. Include operators in that limit. A restart clears
  those sessions. Test login rates, account changes and operator access
  separately from public feed capacity.
- Inspect `sudo journalctl -u aayo -u nginx -u caddy --since today`. The rider proxy caps
  bodies at 8192 bytes like the server and drops request and response
  headers and URLs from access logs. Keep credential logging and debug
  tracing off. Restrict journal access and retention; review error logs
  before sharing. Apply site-specific abuse controls at the edge.
- Rotate the operator password with `sudoedit /etc/aayo/aayo.env` and
  `sudo systemctl restart aayo`. Restarts invalidate sessions. Disable
  compromised devices immediately; rotate tokens in `/admin`, deliver
  replacements privately and verify fresh reports before resuming service.

## Upgrade and rollback

1. Stage a new release as above. Preserve the current release, environment
   and catalogue. Schedule downtime, pause incoming writes and take a
   [verified backup and test restore](backup.md) as `aayo` using the actual
   `DB_PATH`. Run the backup tool from a trusted checkout accessible to
   that account with Bun 1.5.0. Keep encrypted off-host copies. Never copy
   just the open SQLite file.
2. If the database predates schema v5, keep the **same route catalogue**
   on the first start. Aayo uses the assigned route to record each vehicle's
   type. Keep the existing `NETWORK_PATH` and file. If you used the bundled
   pilot, export it with the **old** executable before switching. For
   example, with a new filename in a private working directory:

   ```sh
   /opt/aayo/current/aayo --export-network > previous.json
   "$release/aayo" --check-network previous.json
   sudo install -o root -g aayo -m 0640 previous.json /etc/aayo/previous.json
   ```

   Set `NETWORK_PATH=/etc/aayo/previous.json` in the service environment
   for that upgrade. Verify the assignments before
   [changing service](network.md#supply-an-operator-catalogue).
   With `release` set to the new directory, switch both outputs together:

   ```sh
   sudo systemctl stop aayo
   sudo ln -sfnT "$release" /opt/aayo/current
   sudo systemctl start aayo
   ```

3. Startup may migrate the database. Repeat the health, catalogue, login
   and fleet checks before reopening traffic. Reload a rider tab, zoom to
   street level and open the account page. An older tab can still request
   a road tile or script that only the previous release served. Reloading
   picks up the new asset URLs. Operators must sign in again.
4. For rollback, stop Aayo, restore the snapshot to a **new** path per
   [backup.md](backup.md), restore the prior configuration and release link,
   set `DB_PATH` to the restored file and restart. Reconcile later writes
   and revocations before resuming service.
