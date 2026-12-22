# Run Aayo on Linux

Use one live server on a systemd host with local persistent storage. Caddy
terminates HTTPS and forwards the whole site to `127.0.0.1:3000`. Keep that
port private. Never proxy the demo or share its database with live mode.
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

These commands assume a dedicated host with Caddy 2.10+ installed as a
systemd service. Reserve TCP 80 and 443 for Caddy, point your hostname's
DNS records at the host and allow certificate issuance and renewal. Keep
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
opening the proxy. Merge [deploy/Caddyfile](../deploy/Caddyfile) into the
host configuration, replacing `transit.example.org` with your hostname:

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

## Routine operations

- Probe HTTPS `/healthz` for HTTP 200 and both JSON values. It checks the
  database mode and [location cleanup](maintenance.md). Monitor writes and
  [GPS freshness](devices.md#read-the-dashboard) separately. Alert on stale
  expected vehicles, high latency, 5xx responses, restarts, certificate
  expiry, disk or WAL growth and missed backups.
- Inspect `sudo journalctl -u aayo -u caddy --since today`. The proxy caps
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
