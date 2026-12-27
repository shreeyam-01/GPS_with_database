# Aayo walkthrough

[Open the simulation](https://shreyam1008.github.io/aayo/app.html#/) ·
[नेपालीमा यात्रा योजना](windows.md#rider-guide-in-nepali) ·
[Run the full app](../README.md#run-locally)

You can try the rider examples in the public preview. For accounts, operator
tools and private suggestions, use the [local demo](#try-the-fleet). The pilot
routes, vehicles and fares are examples. Confirm actual boarding places,
service and fares with the operator.

## Find the right bus

At Ratna Park choose **Watch a bus**. The label follows one vehicle as
the distance to its next stop changes. Drag the map to look around; the
crosshair returns to the vehicle. On a phone drag the panel up for the
stop list or down for more map space.

1. In **Plan trip → Where to?** enter **Naya Baneshwar** or **नयाँ बानेश्वर**.
   [New Baneshwor](https://shreyam1008.github.io/aayo/app.html#/plan?to=new-baneshwor)
   has 56 direct boarding choices in the pilot. Choose **Babar Mahal**.
2. Compare the five direct routes. Open **Where to board** for B12.
   The sign reads **Banepa Tindobato**. The next stop is **Buddhanagar**,
   followed by **New Baneshwor**. B1 reaches New Baneshwor too but skips
   Buddhanagar. Check both the sign and the next stop.
3. **Departs** is the estimate for your boarding stop. **Arrives** is for
   where you get off. Choose a timed ride to follow it. After the estimated
   departure, **Board at Babar Mahal** clears. **Get off at New Baneshwor**
   stays on the card as the vehicle approaches.
4. For the return journey, choose **Back → Swap stops** and a B12 towards
   **Ratna Park**. Open **Vehicles** to compare departures. Pick another bus
   marked **Board at New Baneshwor**. The vehicle and time change while the
   destination stays **Babar Mahal**.

**Due** means the latest estimate is under 35 seconds. The bus can
[pass a stop between reports](verification.md#when-a-bus-runs-slowly-or-passes-a-stop).
Wait for **Checking GPS…** after reconnecting. If a signal is missing,
delayed or off route, use **Other departures** or return to the route list.
Only board or get off at a safe, designated stop.

### When no time appears

Compare [B1 to Bhaktapur](https://shreyam1008.github.io/aayo/app.html#/routes?line=B1),
[B21 to Dhulikhel](https://shreyam1008.github.io/aayo/app.html#/routes?line=B21)
and [B20 to Panauti](https://shreyam1008.github.io/aayo/app.html#/routes?line=B20).
The pilot gives GPS devices to all, some and none of their vehicles
respectively. Open the interval to check coverage. A route can still
serve your stops when no vehicle has a usable estimate. An interval
describes the usual service pattern. **Recent traffic** shows travel
times by road section when enough readings are available.

## Plan a different trip

- **Start at your stop.** Tap a stop name to see departures or choose
  **Directions** to use it as a destination. Try
  [Koteshwor → Tinkune](https://shreyam1008.github.io/aayo/app.html#/plan?from=koteshwor&to=tinkune&direct=true)
  for six direct lines. **All stops** includes journeys with changes.
- **Change vehicles.** For [Sankhu → Aakashdhara](https://shreyam1008.github.io/aayo/app.html#/plan?from=sankhu&to=aakashdhara),
  take B8 to Chabahil and M6 onward. Tap **Chabahil** on the map to
  inspect the connection. **Back** restores the full trip with four minutes
  to change. If only the first ride has times, its estimate and fare cover
  that ride alone. Once ready to board at Chabahil, use **Rides from here**
  to search again from the current time.
- **Explore the Valley.** In **Routes → Coverage**, choose **East →
  Nagarkot** or **West → Pipalmod**. From Pipalmod try **Where to? → All
  stops → Banepa Tindobato**. **Browse route ends** keeps your starting stop.
- **Walk to a stop.** Move a pin in **Plan trip** or use **Find my nearest
  stop** to compare stops within 5 km by straight-line distance. Choose
  a stop to check **Walking map**. **Straight line** means the planner
  could not find a mapped path. Check crossings, entrances and access on
  the ground. The planner allows two extra minutes to reach a vehicle.

## Keep a trip

**Save trip on device** remembers the two stops, leaving out precise pins,
vehicles and times. Others using the same browser profile can see it.
Download the [offline map](offline.md) separately to reopen a trip without
a connection. **Routes → Fares & discounts** opens the [fare guide](fares.md).
**Back** returns to the trip with its walking directions.

Search text and precise rider coordinates stay on the device. Requests for
[map tiles](geography.md#downloads-and-browser-delivery) can reveal the area
in view. On a full server, **Sign in → Sign up** creates a rider account.
Use **Saved → Copy to my account** to sync guest bookmarks. **My account**
stores language, home stop and preferred vehicle type. The last eight
selected search stops sync across signed-in devices. See [accounts and
privacy](accounts.md) to clear activity or delete an account.

## Try the fleet

These links use `bun run demo` at `127.0.0.1:3000`. The [Windows demo](windows.md)
prints its own address. In [practice](simulation.md#operator-walkthrough),
use the generated operator password and the practice dashboard instead.

1. Open [Operator](http://127.0.0.1:3000/admin) → **Try demo operator**.
   In **Routes**, search `Baneshwor`, open B1 and check both directions.
   **Add vehicle** registers an editable test vehicle under **Actual**.
2. Choose **Set up GPS → Pair sender → Get pairing code**. In another tab
   on the same computer open [the sender](http://127.0.0.1:3000/tracker),
   enter the ten digits and choose **Pair device**.
3. Verify the vehicle and route, then choose **Cancel and disconnect** to
   finish without sharing a location. Never test with a personal location.

**Vehicle positions are public.** Before collecting any real reports,
obtain authorization, [show the crew what riders see](devices.md#show-the-crew-first)
and practise stopping the feed. A paired phone sends only after activation
while the page is visible. See [driver instructions](tracker.md#driver-guide),
[चालकका लागि नेपालीमा](tracker.md#driver-guide-in-nepali) and
[what to do before skipping stops](devices.md#when-a-vehicle-will-skip-stops).

For a hardware-free test of the full server, use the [530-device rehearsal](simulation.md#rehearse-the-compiled-live-server).
It checks authenticated uploads, the public feed, restart and recovery
using disposable databases.

## Send a correction or a private suggestion

**Routes → Add or correct a route** prepares a draft in the public preview.
On a full server it sends a [community report](community.md) to **Operator →
Review route and stop reports**. Publishing a correction requires a checked
catalogue update.

Private suggestions take a different path. Use test accounts and sample text:

1. In a second browser profile open [the inbox](http://127.0.0.1:3000/inbox)
   and sign up as a test driver. Share the username with the operator.
2. In **Operator → Vehicles → Simulated**, open **Suggestions** for
   `demo-0001`. Invite the test user as **Driver**. A vehicle has one
   recipient. Choose **Fleet office** instead to route notes to an office.
3. In the driver's browser choose **Refresh → Accept on this device**.
   From [the vehicle card](http://127.0.0.1:3000/?line=B1&vehicle=demo-0001),
   choose **Leave a private suggestion** and send a test note.
4. While parked, the driver can use **Read suggestions** in the enrolled
   browser. Only that browser holds the reading key. Read about
   [privacy, handover and recovery limits](suggestions.md) before use.
