# Connect a vehicle to Aayo

[Show the crew first](#show-the-crew-first) ·
[Choose a sender](#choose-a-sender) ·
[Bring a vehicle online](#bring-a-vehicle-online) ·
[सञ्चालकका लागि नेपालीमा](#operator-guide-in-nepali) ·
[Handle a diversion](#when-a-vehicle-will-skip-stops) ·
[Stop or replace a sender](#recover-move-or-retire-a-unit) ·
[GPS protocol](#send-a-gps-fix)

**Vehicle locations are public.** Use an authorized fleet unit, start while
parked and stop sharing before leaving service. Anyone can read `/api/live`.
Only the `admin` operator manages the fleet. A rider account cannot provision
devices. A browser sender can pair with a code; a hardware unit needs
its own device ID and token.

## Show the crew first

Before fitting a unit, show the [driver guide](tracker.md#driver-guide)
or [चालकका लागि नेपालीमा](tracker.md#driver-guide-in-nepali) to the crew
while parked. Start with the [simulation](simulation.md). Leave GPS off.

1. Open **Watch a bus** on a passenger's screen. Show the public name,
   vehicle ID, speed, location, direction and reading age. Anyone can
   save those readings. Use a fleet label without personal details.
2. Have the driver check the sign and next stop in both directions.
   Ask where passengers actually wait, which stops need a request and
   where the return route differs. [Verify the answers](network.md#check-a-boarding-area-in-the-field)
   before publishing a boarding point.
3. Let the driver try **Pair device → Cancel and disconnect** on a test
   phone. Agree on who supplies the phone, power and data, the hours of
   service, and whom to call to stop the feed or report a diversion.
   Resolve concerns before requesting permission for a live trial.
4. Offer [passenger suggestions](suggestions.md) separately. The crew can
   run GPS without an inbox. A participating driver or an authorized
   office can receive notes. Do not enroll anyone by default.

For the first authorized trial, have a second person follow the vehicle
on the rider map. End the trial while parked. Ask the crew to stop the
sender, verify that the reading time stops advancing and check that the
marker disappears. A final position can remain visible for five minutes.
For an offline stop or continued updates, [disable the device](#recover-move-or-retire-a-unit).
Ask what was hard to use before equipping another vehicle.

**जडान गर्नुअघि:** गाडी रोकेर चालकलाई नमुना नक्सामा यात्रुले के देख्छन्
देखाउनुहोस्। सुरुमा स्थान नपठाई फोन जोड्ने र छुट्याउने अभ्यास गर्नुहोस्।
बाटो र बिसौनी दुवै दिशामा जाँच्नुहोस्। फोन, चार्ज र डाटाको खर्च कसले
बेहोर्छ, सेवा कहिले सुरु र बन्द हुन्छ र समस्या परे कसलाई खबर गर्ने भन्ने
कुरा मिलाउनुहोस्। अनुमति लिएर मात्र स्थान सार्वजनिक गर्नुहोस्। सुझाव
नलिए पनि जीपीएस चल्छ।

## Choose a sender

| What you have | What to check before fitting it |
| --- | --- |
| A fleet phone | Use the [browser sender](tracker.md). Check power, a secure mount, location accuracy and whether the screen can stay on. Locking it or switching apps stops sharing. |
| An HTTPS tracker | Confirm it can send [the six JSON fields](#send-a-gps-fix) over HTTPS with the device token in a header. Test one device in each direction while a second person checks the map. |
| A programmable unit or native driver app | If the connection stays open across readings, try [streaming gRPC](#grpc-for-a-native-tracker). If the modem reconnects for most fixes, test HTTPS JSON first. Check both directions on the intended mobile network. |
| A USB receiver or an existing tracking service | Identify the receiver's output and who can authorize access. A separate program must read it, translate units and send authenticated reports. Aayo has no built-in serial reader or third-party tracker connector. |

For example, [Traccar Client](https://www.traccar.org/client-configuration/)
has separate settings for moving updates, stationary reports and offline
buffering. Check these with the installer. Aayo needs the **original
capture time**. A late upload can already be too old for predictions.
Never stamp a cached position with the current time. Test loss of data
service and stopping at the end of a shift before relying on the feed.

**Check a stopped vehicle.** A new reading at the same position can keep
the vehicle listed as **Due**. Retrying the same reading leaves the
original time in place. Watch the reading age on the rider map and check
the device's clock if the age keeps increasing. In the
[New Baneshwor test](verification.md#a-stopped-bus-and-a-retried-reading),
a first upload arrived 50 seconds late. The server accepted the position,
but it was already too old to show a departure.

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
   shell commands and source control. After pairing, choose **Done**.
   In **Devices**, check for **Live** and a recent reading. On a narrow
   screen the age appears just below **Live**; on a wider screen it appears
   under **Last fix**. Open the vehicle name to verify the position,
   direction and next stop on the rider map. Sign out of admin.

For an existing phone, edit the device in **Devices**. Assign and enable
it first, save, then use **Pair sender** or **Replace code**. Claiming the
new code ends earlier access, including a hardware token. **Paired** means
access has been granted; it can appear before any GPS reading arrives.

Vehicle and device IDs are case-sensitive, immutable and unique within their
type: 2–32 ASCII letters, digits, `_` or `-`, starting with a letter or digit.
The `demo-` prefix is reserved regardless of case.

## Operator guide in Nepali

**गाडीको स्थान सबैले देख्न सक्छन्।** स्थान सार्वजनिक गर्ने अनुमति लिएर मात्र
सुरु गर्नुहोस्। चालकसँग सेवा समय र स्थान पठाउन रोक्ने तरिका पक्का गर्नुहोस्।
सञ्चालकको ड्यासबोर्ड अङ्ग्रेजीमा छ। तल पर्दामा देखिने नामहरू नै राखिएका छन्।

1. **मार्ग जाँच्नुहोस्।** आफ्नो संस्थाको आधिकारिक HTTPS साइटमा `/admin`
   खोल्नुहोस्। `admin` खाताबाट साइन इन गर्नुहोस्। पासवर्ड चालकलाई नदिनुहोस्।
   **Routes** मा बिसौनी खोजेर मार्ग खोल्नुहोस्। **Towards** सँगैको दुईवटा
   तीर भएको बटन थिचेर दुवै दिशाका बिसौनी जाँच्नुहोस्। वास्तविक सेवाका लागि
   [सञ्चालकले पुष्टि गरेको मार्ग](network.md#supply-an-operator-catalogue) चाहिन्छ।
2. **गाडी दर्ता गर्नुहोस्।** **Add vehicle** थिच्नुहोस्। **Vehicle ID** मा
   `bus-21` जस्तो स्थायी सङ्केत र **Vehicle name** मा यात्रुले चिन्ने नाम
   राख्नुहोस्। चालकको नाम वा फोन नम्बर नराख्नुहोस्। गाडीको प्रकार र मार्ग
   जाँचेर फेरि **Add vehicle** थिच्नुहोस्।
3. **फोन जोड्नुहोस्।** **Set up GPS → Pair sender** छान्नुहोस्।
   **Assigned vehicle** मा सही गाडी छ भने **Get pairing code** थिच्नुहोस्। दस अङ्कको
   कोड तोकिएको व्यक्तिलाई मात्र दिनुहोस्। पाँच मिनेटभित्र गाडीको फोनमा
   `/tracker` खोलेर कोड हाल्नुहोस्। [चालकको निर्देशन](tracker.md#driver-guide-in-nepali)
   अनुसार गाडी रोकेको बेला मात्र स्थान पठाउन सुरु गर्नुहोस्।
4. **यात्रुको नक्सा जाँच्नुहोस्।** फोन जोडिएपछि **Done** थिच्नुहोस्। गाडी
   नचल्दासम्म पहिलो विवरण नआउन सक्छ। **Devices** मा **Live** देखिएको
   र पछिल्लो विवरण ताजा भएको जाँच्नुहोस्। कति समयअघि विवरण आयो भन्ने
   कुरा फोनमा **Live** मुनि र ठूलो पर्दामा **Last fix** मुनि देखिन्छ।
   गाडीको नाम थिचेर नक्सामा स्थान, दिशा र अर्को बिसौनी जाँच्नुहोस्।
   गाडी चलाएको बेला चालकलाई फोन चलाउन नलगाउनुहोस्।
5. **सेवा बन्द गर्नुहोस्।** गाडी रोकेपछि फोनमा **पठाउन रोक्नुहोस्** थिच्नुहोस्।
   अन्तिम स्थान पाँच मिनेटसम्म देखिन सक्छ। रोक्दा इन्टरनेट थिएन वा स्थान
   अझै आइरहेको छ भने **Devices** मा उपकरणसँगैको पेन्सिल थिच्नुहोस्। **Device enabled**
   को चिनो हटाएर **Save changes** थिच्नुहोस्। विवरण जाँचेर फेरि **Save changes**
   थिच्नुहोस्। नक्साबाट गाडी हटेको जाँच्नुहोस्। काम सकेपछि **Sign out** गर्नुहोस्।

यात्रुका निजी सुझाव लिनु ऐच्छिक हो। **Vehicles → Suggestions** मा सहमति दिएको
चालक वा आधिकारिक कार्यालयमध्ये एकलाई मात्र निमन्त्रणा दिनुहोस्। सुझाव नलिए
पनि जीपीएस चल्छ। [सुझाव र जिम्मेवारी हस्तान्तरण](suggestions.md#change-of-driver-company-or-device)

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
| Live | At most 45 s old and matched to the assigned route. Eligible for arrival estimates. |
| Off route | At most 45 s old, but more than 60 m from the route or waiting for movement to confirm the match. No arrival estimates. |
| Stale | Over 45 s old, including previously off-route readings. Check power, signal and phone visibility. No arrival estimates. |

Stale and off-route positions can still appear publicly through **5 minutes**
after capture. If a position falls outside the [street map](geography.md#drawing-conventions),
the rider screen shows the last coordinates and route with a coverage warning.
Stopping the sender leaves the last fix in place. The server
keeps one fix per device; [cleanup](maintenance.md) removes fixes older than
24 hours at startup and normally once a minute.

**The dot is back on the route but the status still says Off route.**
Check the assignment, road layout and GPS accuracy. After a diversion
or a change to the route shape while the vehicle was parked,
Aayo needs two consecutive readings near the route, at most 45 seconds
apart. The latest must show movement along it. A vehicle waiting at a
stand may stay off the departure board until it leaves. Check again after
it moves. [How the server checks the return](architecture.md#returning-from-a-diversion)

## When a vehicle will skip stops

**Suspend the feed before a known diversion.** A vehicle can pass very
close to the assigned route, or even follow the same street, without
serving your stop. GPS cannot tell which stops the crew intends to skip.

1. In **Devices**, check the vehicle and device IDs. Tap the pencil,
   clear **Device enabled**, select **Save changes**, review the warning
   and select **Save changes** again. Keep the assignment.
2. Confirm **Disabled** and check the rider map after it refreshes. The
   server clears the position and refuses further reports. A disconnected
   rider can still see an older reading. Announce the change through your
   usual passenger information channels.
3. If the service is changing, first edit the vehicle and select the
   approved route for its type. Once the vehicle resumes its assigned
   service, enable the device and save. Expect **No fix**. Discard queued
   readings. A hardware unit can use its existing token. For a mounted
   phone, issue a fresh pairing code and have the crew
   [pair while parked](tracker.md#driver-guide).
4. Check for **Live**, then verify the sign, direction and next stop on the
   rider map.

**गाडीले केही बिसौनी छाड्ने भए:** अर्को बाटो लाग्नुअघि **Devices** मा
सही उपकरणको पेन्सिल थिच्नुहोस्। **Device enabled** को चिनो हटाएर
**Save changes** थिच्नुहोस्। विवरण जाँचेर फेरि **Save changes** थिच्नुहोस्।
**Disabled** देखिएपछि यात्रुको नक्साबाट गाडी हटेको जाँच्नुहोस्। छुट्ने
बिसौनीबारे यात्रुलाई छुट्टै खबर गर्नुहोस्। पुरानै मार्गमा सेवा सुरु गर्दा
**Device enabled** मा चिनो लगाएर सेभ गर्नुहोस्। नयाँ विवरण नआउँदासम्म
**No fix** देखिन्छ। फोन भए गाडी रोकेर नयाँ कोडले फेरि जोड्नुहोस्।
**Live** देखिएपछि दिशा र अर्को बिसौनी जाँच्नुहोस्।

**Off route** देखिँदा समयको अनुमान रोकिन्छ। गाडी मार्गबाट ६० मिटरभन्दा
टाढा गएको हुन सक्छ। फर्केपछि पनि मार्ग नजिकैका दुईवटा विवरण लगातार
आउनुपर्छ। ती विवरणबीच ४५ सेकेन्डभन्दा बढी फरक हुनु हुँदैन। पछिल्लो
विवरणले गाडी मार्गमा अघि बढेको देखाउनुपर्छ। रोकिराखेको गाडी चल्न
थालेपछि फेरि जाँच्नुहोस्।

## Recover, move or retire a unit

- **Lost unit or exposed token:** edit the device, clear **Device enabled**,
  save and confirm immediately. **Rotate token** and confirm to revoke the old
  token. Provision the replacement privately, then re-enable and verify a new
  fix. Rotation preserves the assignment and enabled state. If the token
  dialog or creation response was lost, refresh the fleet and rotate the
  existing device's token.
- **A paired phone stopped offline:** disable the device and confirm the last
  position has cleared. The phone stops sending locally, but the server may
  have missed its disconnect request. Re-enable the device and pair again
  when the crew is ready to resume. See the [Android handover test](verification.md#gps-and-the-inbox-on-one-phone).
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

For managed vehicles, provision a [fleet client certificate and a
per-device token](deployment.md#mutual-tls-for-gps-hardware). If the
tracker cannot present a certificate, use a trusted gateway that can
authenticate the tracker and forward the original reading. The gateway
must select a different token for each registered unit. A paired phone
reports directly to the rider hostname with its temporary credential.

Native driver apps and capable GPS units can use a [bidirectional gRPC
stream](#grpc-for-a-native-tracker). Both transports use the same device
IDs, motion and accuracy limits. A tracker that can send an ordinary
HTTPS request can continue using the JSON format below.

`POST /api/telemetry` over HTTPS with `Authorization: Bearer <token>` and
`Content-Type: application/json`. Use the exact 43-character base64url token
without padding. Verify TLS, refuse redirects and omit cookies. Send one
JSON object with six required fields and optional `accuracyM` (body limit: 8 KiB):

| Field | Source and limits |
| --- | --- |
| `deviceId` | Registered device ID string. The server resolves vehicle and route. |
| `recordedAt` | ISO 8601 capture time with `Z` or offset such as `+05:45`. Use millisecond precision. |
| `latitude` | Decimal degrees north, 27.5–27.9 inclusive. |
| `longitude` | Decimal degrees east, 85.1–85.6 inclusive. |
| `speedKmph` | 0–140 km/h inclusive. Multiply m/s by 3.6 or knots by 1.852. |
| `headingDegrees` | Course clockwise from north, 0 inclusive to 360 exclusive (east = 90). |
| `accuracyM` | Optional positive horizontal accuracy in metres. Include when available. The server rejects uncertainty above 30 m. |

Example from a tracker on the certificate-protected site, shown with a
placeholder token and an illustrative capture time:

```http
POST /api/telemetry HTTP/1.1
Host: gps.example.org
Authorization: Bearer <device-token>
Content-Type: application/json
Content-Length: 157

{"deviceId":"gps-21","recordedAt":"2026-12-26T09:14:32.810+05:45","latitude":27.70615,"longitude":85.31622,"speedKmph":17,"headingDegrees":175,"accuracyM":8}
```

Let the HTTPS library frame the body and present the certificate during
the TLS handshake. Keep the private key on the device. A successful new
report returns `202 {"status":"accepted"}` after the database commit.
The server looks up the vehicle and route; the sender cannot select them.

Use JSON numbers for coordinates and motion. Catalogue and public `point`
arrays use `[longitude, latitude]`. Skip unreliable measurements; never fill
missing motion with arbitrary zeroes. A heading of `0` means travel due
north. The [phone sender](tracker.md#readings-and-privacy) waits for
movement before reporting a course and checks accuracy (30 m or better)
and age (at most 10 s) locally.

The server compares each new point with the last accepted position. A
distance above `60 m + (140 km/h × elapsed capture time)` is implausible,
allowing for two 30 m uncertainty radii. A rejected point does not change
the last fix, route match, traffic or prediction age. An authenticated
operator can see the last rejection reason and time for up to five minutes
in the current process. A plausible point away from the road instead
uses the [diversion rules](architecture.md#returning-from-a-diversion).

**Check the direction as well as the dot.** On a winding road, the closest
stretch of the assigned route can be several stops away by road. The
[route match](architecture.md#from-positions-to-a-trip) can use the previous
reading to distinguish nearby stretches. The public coordinates and capture
time stay as reported. A gap over 45 seconds breaks that comparison. If
the vehicle was already off route, the first new reading alone cannot
restore estimates.

During a field trial, have a passenger compare the destination and next
stop in both directions, especially on bends and when leaving a terminal.
A stationary receiver may have no reliable course. Check again once the
vehicle is moving. If the direction stays wrong, check the sender's heading
units, route assignment and road geometry before relying on the estimates.

Synchronize clocks. The server accepts capture times from **90 s behind to
10 s ahead** of server time, inclusive, and no earlier than assignment.
Send increasing timestamps, typically every 5–10 s, one request at a time.
Leave at least 250 ms between new fixes reaching the server per device.
Stagger reporting across the interval. For example, 300 units on a
ten-second cycle average 30 authenticated requests per second. Each POST
carries one device's fix. Aayo can commit simultaneous valid reports
together without distributing a fleet credential to drivers. At ten
seconds per fix, 2,000 units produce 200 POSTs/s. Reuse the HTTPS
connection [when the radio permits](capacity.md#mutual-tls-and-connection-reuse).
Randomize the initial offset over
the ten seconds, including after a power outage. A rider's five-second
refresh is independent of this upload rate. See the [capacity
measurements](capacity.md#what-ran-inside-the-8-gib-limit).

For a trial, [compare both reporting intervals](verification.md#when-a-bus-runs-slowly-or-passes-a-stop)
on the same route. Record the time a vehicle actually stops and leaves,
and count any vehicles that pass without stopping. A fix near a stop is
insufficient to confirm boarding.

### One-shot test from a terminal

Use a **private test deployment** with a disposable assigned device and a
trusted HTTPS certificate. This posts a synthetic Ratna Park reading stamped
with the current UTC time. Replace the hostname and device ID first. Run in
an interactive terminal with Python 3; enter the token only at the hidden
prompt. The example aborts if hidden input is unavailable.
It uses the default token-only configuration. For mutual TLS, use the
GPS hostname and pass a verified client context to `HTTPSConnection`:
create it with `ssl.create_default_context()`, load the device chain and
key with `context.load_cert_chain(...)` and pass `context=context`.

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
| `422` with `code: "accuracy"` or `"jump"` | Discard this sample and wait for a fresh, reliable position. Check the receiver if rejections persist. |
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

In [local practice](simulation.md#shared-local-service), `GET /fleet`
also returns `worker: { enabled, state }` and flags managed devices
with `managed: true`. `PUT /worker` accepts `{"enabled":false}` or
`{"enabled":true}`. `POST /vehicles/:id/simulate` requires the vehicle
revision and an empty JSON object; it returns `201` with the new device
`id`. It cannot replace a device already assigned to that vehicle.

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

## gRPC for a native tracker

Use this on the [client-authenticated GPS hostname](deployment.md#enable-grpc-for-trackers)
only. Generate an HTTP/2 client from [telemetry.proto](../backend/src/telemetry.proto)
using the gRPC tools for the device's language. Use the TLS library's
normal server verification and present the client certificate and key.
Do not use gRPC-Web. Keep the public rider map and [paired phone](tracker.md)
on the original HTTPS API.

1. Open `aayo.gps.v1.Telemetry/Track` once per device. Attach
   `authorization: Bearer <device-token>` as call metadata. If the
   assignment revision is known, also send `if-match: "<revision>"`.
   Keep the quotes. A gateway can multiplex distinct streams with
   different tokens on one connection.
2. Send one `Fix` every ten seconds, starting at a random offset. Use
   `device_id` and `recorded_at_ms` (Unix milliseconds at capture).
   Set both `speed_kmph` and `heading_degrees` explicitly, **even at zero**.
   `latitude`, `longitude`, speed, heading and optional `accuracy_m` are
   double precision. Keep every message below 1,024 bytes.
3. Read one `Receipt` for that timestamp before sending again. The
   reply contains only `recorded_at_ms` and `result`. No route, rider
   identity, map or credentials travel back on this stream.
4. For a single reading, `aayo.gps.v1.Telemetry/Report` takes the same
   message, metadata and certificate and returns one receipt. A
   non-gRPC tracker can send the [equivalent JSON](#send-a-gps-fix) to
   `POST /api/telemetry` on the same GPS hostname.

| Receipt or terminal status | Driver app action |
| --- | --- |
| `ACCEPTED` | SQLite committed the report. Continue at the normal cadence. |
| `DUPLICATE` | The identical fix was already stored. Discard the retry. |
| `ACCURACY` or `JUMP` | The fix was rejected. Keep the stream and wait for a new reading. |
| `INVALID_ARGUMENT` | Check the schema, units, capture clock and bounds before opening a new call. |
| `UNAUTHENTICATED` | Stop. Have the operator check the token, pairing and enabled state. |
| `FAILED_PRECONDITION` | Check assignment and timestamp order. Discard any old queue. |
| `RESOURCE_EXHAUSTED` | Check message size and reduce the reporting rate. |
| `UNAVAILABLE`, `INTERNAL`, timeout, lost stream or unknown result | Treat a missing receipt as unconfirmed. Reconnect with backoff and jitter. Retry the exact fix only while current, or send a newer one. |

Use a per-reading deadline (four seconds in the staging worker). The
server ends a stream after 45 seconds of inactivity. After a radio gap
reconnect using the same trust policy. Never switch off TLS or try a
hardware token on the public site after a refusal. The [compiled staging
worker](service.md#standalone-gps-worker) and [independent Python
client](../tools/mtls-smoke.py) exercise the two RPCs.

**For a dedicated Go tracker:** with grpc-go v1.85.0, the following
options on `grpc.NewClient` reduced [traffic and client memory](capacity.md#flow-control-on-a-dedicated-tracker).
`deviceTLS` is a `*tls.Config` with the GPS hostname, trusted server
roots and client key pair. Use `google.golang.org/grpc` and its
`credentials` package.

```go
conn, err := grpc.NewClient("gps.example.org:443",
    grpc.WithTransportCredentials(credentials.NewTLS(deviceTLS)),
    grpc.WithDisableRetry(),
    grpc.WithStaticStreamWindowSize(65535),
    grpc.WithReadBufferSize(4096),
    grpc.WithWriteBufferSize(4096),
)
```

Handle `err`, keep the connection for the shift and close it on exit.
Use the generated client with per-call metadata and `Track` as above.
The window also affects other streams on that connection. Keep map
downloads and bulk transfers on separate connections. Test on the
actual device before selecting buffer sizes.

### When the connection drops

An upload can reach SQLite even if its reply never reaches the tracker.
Keep at most one unconfirmed fix. On timeout, back off with jitter and
open a verified connection. If a newer reliable reading is available,
send that one. Otherwise retry the original once while it is still
current, preserving every field and the capture timestamp. An identical
retry of the latest committed fix returns `DUPLICATE` and leaves its age
unchanged. The same rule applies to [JSON retries](#delivery-and-retries).

During a field trial count fresh connections, timeouts, accepted fixes,
duplicate receipts and bytes sent **and received** per hour. Watch the
age of the last confirmed position on the rider map. A gap over 45 seconds
can interrupt predictions even if the next upload succeeds. Compare
[reused and reopened connections](capacity.md#bun-and-go-gps-senders)
before choosing a protocol. Configure it explicitly; a refused certificate
or token always requires operator attention.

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

When `/api/network` includes `pairingOnly: true`, the browser must use
`/api/sender/pair`. Hardware verification on the rider site returns 403
and hardware telemetry there returns 401. The GPS hostname accepts
the catalogue GET and hardware telemetry POST, plus the two optional
[gRPC calls](#grpc-for-a-native-tracker) when enabled.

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
