# Connect a vehicle to Aayo

**Vehicle locations are public.** Use an authorized fleet unit, start while
parked and stop sharing before leaving service. Anyone can read `/api/live`.
Only the `admin` operator manages the fleet. A rider account cannot provision
devices. A browser sender can pair with a code; a hardware unit needs
its own device ID and token.

## Bring a vehicle online

1. Open the [deployed HTTPS site](deployment.md). Check `/healthz` reports
   `mode: "live"` and verify the [operator catalogue](network.md#supply-an-operator-catalogue)
   covers the service. Live mode can still use the illustrative pilot.
2. Sign in at `/admin` as `admin` with the configured `ADMIN_PASSWORD`.
   Choose **Actual** if the switch appears. Simulated rows are read-only;
   records created in the local demo stay in its database.
3. **Routes**: search for a stop in English or Nepali, filter by type and
   open a route. Check its two termini, path and stop order. **Add vehicle**
   preselects that route. You can also use **Vehicles → Add vehicle** and
   select the route there. Enter a stable ID (e.g. `bus-21`) and a public
   name (e.g. `Valley Bus 21`).
   Avoid personal details. The initial route fixes the vehicle type. A bus
   can move from B1 to B2 after confirmation. It cannot move onto a tempo
   route. The GPS sender cannot choose a route.
4. Choose **Set up GPS** on the confirmation or vehicle row. Review the
   suggested device ID and assignment. Each device can serve one vehicle and
   each vehicle can have one device. New devices start enabled.
   - **Pair sender → Get pairing code**: give the ten digits privately
     to the [mounted phone](tracker.md). The QR on a remote HTTPS deployment
     opens the sender page. It contains only the page address. The code lasts
     five minutes. **Cancel code** withdraws it. **Done** leaves it valid.
   - **GPS hardware → Add device**: transfer the one-time token privately
     before selecting **Done**. Store it in protected device storage or an
     approved secret manager. Configure [hardware telemetry](#send-a-gps-fix).
     For a spare, use **Devices → Add device → GPS hardware → Unassigned**.
5. Keep codes and tokens out of URLs, screenshots, shared clipboards, logs,
   shell commands and source control. Check that **Last fix** advances.
   Open the vehicle name on the rider map to verify its position and route.
   Sign out of admin.

For an existing phone, edit the device in **Devices**. Assign and enable
it first, save, then use **Pair sender** or **Replace code**. Claiming the
new code ends earlier access, including a hardware token. **Paired** means
access has been granted; it can appear before any GPS reading arrives.

Vehicle and device IDs are case-sensitive, immutable and unique within their
type: 2–32 ASCII letters, digits, `_` or `-`, starting with a letter or digit.
The `demo-` prefix is reserved regardless of case.

## Read the dashboard

Check **Updated** (Nepal time) first. The dashboard refreshes every 10 seconds;
if it shows the last update after an error, use **Retry** before judging ages.
In **Vehicles** or **Devices**, search by vehicle name, either ID, route code
or mode. Combine **Feed status** with **Sort by** ID, vehicle name, route code,
oldest fix or newest fix. Missing fixes sort last; filter **No fix** separately.
The Live, Off route and Stale counters open the matching devices. **Events**
searches the latest 100 fleet changes by action or subject, newest first.

Age is measured from the GPS reading to the server snapshot, in seconds.

| Feed | Meaning and action |
| --- | --- |
| No device / Unassigned | Link the vehicle and device in **Devices**. |
| Disabled | Reporting is blocked, even if assigned. Confirm authorization before enabling. |
| No fix | Enabled and assigned, with no retained reading. Check GPS, clock, connectivity and sender response. |
| Live | At most 45 s old and within 250 m of the route shape. Eligible for arrival estimates. |
| Off route | At most 45 s old but over 250 m from the shape. Check assignment, detours, GPS accuracy and catalogue geometry. No arrival estimates. |
| Stale | Over 45 s old, including previously off-route readings. Check power, signal and phone visibility. No arrival estimates. |

Stale and off-route positions can still appear publicly through **5 minutes**
after capture. If a position falls outside the [street map](geography.md#drawing-conventions),
the rider screen shows the last coordinates and route with a coverage warning.
Stopping the sender leaves the last fix in place. The server
keeps one fix per device; [cleanup](maintenance.md) removes fixes older than
24 hours at startup and normally once a minute.

## Recover, move or retire a unit

- **Lost unit or exposed token:** edit the device, clear **Device enabled**,
  save and confirm immediately. **Rotate token** and confirm to revoke the old
  token. Provision the replacement privately, then re-enable and verify a new
  fix. Rotation preserves the assignment and enabled state. If the token
  dialog or creation response was lost, refresh the fleet and rotate the
  existing device's token.
- **Swap units:** stop the old sender. Disabling alone keeps the vehicle
  reserved and preserves the token. Set **Assigned vehicle → Unassigned**
  and save before assigning another unit. To move the same unit, select a
  free vehicle. For a route change, edit the vehicle instead.
- **Retire:** **Delete device** permanently revokes its token and removes
  its fix. Unassign or delete the device before **Delete vehicle**.

Changing assignment, enabled state or route, or rotating a token, clears the
last fix and resets the earliest acceptable capture time. Discard queued
readings and take a new fix after saving. A name-only edit keeps the fix.

## Send a GPS fix

`POST /api/telemetry` over HTTPS with `Authorization: Bearer <token>` and
`Content-Type: application/json`. Use the exact 43-character base64url token
without padding. Verify TLS, refuse redirects and omit cookies. Send one
JSON object with exactly these required fields (server body limit: 8 KiB):

| Field | Source and limits |
| --- | --- |
| `deviceId` | Registered device ID string. The server resolves vehicle and route. |
| `recordedAt` | ISO 8601 capture time with `Z` or offset such as `+05:45`. Use millisecond precision. |
| `latitude` | Decimal degrees north, 27.5–27.9 inclusive. |
| `longitude` | Decimal degrees east, 85.1–85.6 inclusive. |
| `speedKmph` | 0–140 km/h inclusive. Multiply m/s by 3.6 or knots by 1.852. |
| `headingDegrees` | Course clockwise from north, 0 inclusive to 360 exclusive (east = 90). |

Use JSON numbers for coordinates and motion. Catalogue and public `point`
arrays use `[longitude, latitude]`. Skip unreliable measurements; never fill
missing motion with arbitrary zeroes. A heading of `0` means travel due
north. The [phone sender](tracker.md#readings-and-privacy) waits for
movement before reporting a course and checks accuracy (30 m or better)
and age (at most 10 s) locally.

**Check the direction as well as the dot.** On a winding road, the closest
stretch of the assigned route can be several stops away by road. The
[route match](architecture.md#from-positions-to-a-trip) can use the previous
reading to distinguish nearby stretches. The public coordinates and capture
time stay as reported. After a gap over 45 seconds or an off-route fix, the
next match starts with the new reading alone.

During a field trial, have a passenger compare the destination and next
stop in both directions, especially on bends and when leaving a terminal.
A stationary receiver may have no reliable course. Check again once the
vehicle is moving. If the direction stays wrong, check the sender's heading
units, route assignment and road geometry before relying on the estimates.

Synchronize clocks. The server accepts capture times from **90 s behind to
10 s ahead** of server time, inclusive, and no earlier than assignment.
Send increasing timestamps, typically every 5–10 s, one request at a time.
Leave at least 250 ms between new fixes reaching the server per device.

### One-shot test from a terminal

Use a **private test deployment** with a disposable assigned device and a
trusted HTTPS certificate. This posts a synthetic Ratna Park reading stamped
with the current UTC time. Replace the hostname and device ID first. Run in
an interactive terminal with Python 3; enter the token only at the hidden
prompt. The example aborts if hidden input is unavailable.

```sh
python3 -I -B - <<'PY'
import datetime, getpass, http.client, json, re, warnings

host = "transit.example"
device = "gps-21"
warnings.simplefilter("error", getpass.GetPassWarning)
token = getpass.getpass("Test device token: ")
if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
    raise SystemExit("Check the device token.")
fix = dict(deviceId=device, latitude=27.70615, longitude=85.31622,
           speedKmph=17, headingDegrees=175,
           recordedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds"))
conn = http.client.HTTPSConnection(host, timeout=8)
try:
    conn.request("POST", "/api/telemetry", json.dumps(fix), {
        "Authorization": "Bearer " + token, "Content-Type": "application/json"})
    response = conn.getresponse()
    print("HTTP", response.status)
    if response.status == 202:
        status = json.load(response)["status"]
        print(status if status in ("accepted", "duplicate") else "Unexpected status")
finally:
    conn.close()
PY
```

### Delivery and retries

| HTTP | Action |
| --- | --- |
| `202` | `{"status":"accepted"}` stores the fix. `{"status":"duplicate"}` acknowledges an identical retry without refreshing its age. Both complete delivery. |
| `400`, `415`, `422` | Correct malformed JSON, media type, or fields/ranges/clock respectively. Check for extra keys and missing time zone. |
| `401` | Stop. Check device ID, Bearer header, token rotation and enabled state. |
| `413` | Keep the complete request body within 8 KiB. |
| `409` | Check assignment. Discard readings before assignment or older than the latest fix. Different values at the same instant conflict; check for a second sender. |
| `429` | Slow down and space new reports apart. |
| Timeout, connection loss or `5xx` | Delivery uncertain. Back off with jitter and a bounded retry count; prefer the next fresh reading over a backlog. |

API errors include a JSON `message`. If retrying, resend the original timestamp
and values unchanged while valid. Only the **latest** fix can match a duplicate
(same parsed millisecond, coordinates, speed and heading). Never redate a
reading to bypass a clock or ordering error.

## Administrative API

Send `Origin` equal to the configured `APP_ORIGIN` (scheme, host and port,
no path or trailing slash) on **all session and admin writes**, including
login and logout. For `http://127.0.0.1:PORT`, `http://localhost:PORT` is
also allowed. Use `Content-Type: application/json` for JSON bodies.

`POST /api/session` with `username` set to `admin` and `password` set to the
operator secret. Check `authenticated` and `user.role == "admin"`; retain the
returned session cookie for `/api/admin/*`. `GET /api/session` checks identity;
`DELETE /api/session` signs out. Sessions expire after eight hours or restart.
See [accounts](accounts.md) for cookie details, demo login and sign-in limits.

Paths below are relative to `/api/admin`. Supply exactly the listed fields;
`vehicleId` is an existing actual vehicle ID or JSON `null`, `enabled` a
boolean. Use `routes[].id` from `GET /api/network` for `routeId`. A trimmed
vehicle name needs 2–48 characters including a letter or number; control and
format characters are excluded except ZWNJ and ZWJ.

| Request | JSON fields | Success |
| --- | --- | --- |
| `GET /fleet` | — | `200` `time`, `vehicles[]`, `devices[]`, `events[]` |
| `POST /vehicles` | `id`, `name`, `routeId` | `201` `{"ok":true}` |
| `PUT /vehicles/:id` | `name`, `routeId` | `200` `{"ok":true}` |
| `POST /devices` | `id`, `vehicleId` | `201` `{"token":"…"}` |
| `POST /senders` | `id`, `vehicleId` (required) | `201` device created with `code`, `expiresAt`, `revision` |
| `POST /devices/:id/pair` | — | `200` new `code`, `expiresAt`, `revision` |
| `POST /devices/:id/cancel` | `code` | `200` `{"ok":true}` |
| `PUT /devices/:id` | `vehicleId`, `enabled` | `200` `{"ok":true}` |
| `POST /devices/:id/rotate` | — | `200` `{"token":"…"}` |
| `DELETE /devices/:id` or `DELETE /vehicles/:id` | — | `200` `{"ok":true}` |

Fleet times (`time`, nullable device `lastFix`, event `at`) are Unix
milliseconds. Each vehicle and device includes `simulated` and `revision`.
For **every `:id` write**, including rotation, quote the target row's current
`revision` exactly: `If-Match: "revision-value"`. Collection creates need no
revision. Missing preconditions return `428`; mismatches return `412`.
Refetch `/fleet` and review changes before resubmitting. A route change also
changes the assigned device's revision.

`401` requires sign-in; `403` indicates role, origin or simulator restrictions.
Check missing records on `404`, duplicate IDs or occupied vehicles on `409`,
and validation or unknown routes on `422`. After an uncertain write, inspect
the fleet before retrying, especially for one-time token responses.

## Pairing protocol

Use an enabled, assigned device. Give the authorized sender the **ten-digit
string** privately. Preserve any leading zeroes. Codes are valid for five
minutes and single-use. Issuing another for the same device replaces the
pending code. Until a code is redeemed, the current sender can keep working.
At most 64 codes can be pending on a server.

The following POST requests require the configured `Origin`. Use JSON,
HTTPS, no cookies and no redirects. Keep codes and tokens out of URLs,
logs and browser storage. Responses use `Cache-Control: no-store`.

| Path | JSON body | Result |
| --- | --- | --- |
| `/api/sender/pair` | `code` | The assignment, a temporary `token` and `expiresAt` |
| `/api/sender/verify` | `deviceId` + hardware Bearer header | The assignment only |
| `/api/sender/stop` | `deviceId` + temporary Bearer header | End the matching temporary credential |

An assignment includes `deviceId`, `revision`, `demo`, `vehicle` and `route`
(code, mode and both endpoints). Confirm them before starting GPS. Send
`If-Match: "revision-value"` with browser telemetry. A changed assignment
stops reporting, even if a hardware token remains valid. Standalone hardware
using the [existing protocol](#send-a-gps-fix) may omit that precondition.

Redeeming a code **revokes the previous hardware token and browser sender**
and clears the previous fix. To return to dedicated hardware, rotate the
token. A temporary credential expires after 12 hours, on server restart,
or on a device revision change. Stopping in the browser discards the key
locally and requests server revocation. If offline, disable the device at
the server to end access immediately. Code and temporary key digests live
only in connection-local memory. Operator rows can include `pairingExpiresAt`
and `senderExpiresAt` in Unix milliseconds. A credential can be valid before
GPS starts; confirm service from **Last fix**. After 20 rejected code claims
in one minute, the server returns `429` while that limit holds.
