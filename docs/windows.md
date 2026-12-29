# Aayo on Windows

[Watch a bus](#watch-a-bus) · [Use a phone](#use-a-phone) ·
[नेपालीमा यात्रा योजना](#rider-guide-in-nepali)

## Watch a bus

1. Sign in to GitHub. Open [successful Verify Aayo runs](https://github.com/shreeyam-01/GPS_with_database/actions/workflows/verify.yml?query=is%3Asuccess)
   and choose the run for the branch and commit you want to try. Under
   **Artifacts**, download **Aayo-Windows-x64.zip**. Right-click the zip and
   choose **Extract All**. Already have the extracted folder? Start at step 2.
2. Double-click **Aayo-Demo.exe** on a 64-bit Intel or AMD Windows PC. No
   installer, Bun, database, GPS receiver or administrator account is needed.
   This review build is unsigned. Only run a build you trust. If your device
   blocks it, follow your organisation's policy or build from source below.
3. Keep the console window open. If the browser doesn't open, copy the
   address starting with `http://127.0.0.1:` from that window into Edge.
   Aayo chooses an available port each time.
4. At Ratna Park click **Watch a bus**. The arrow follows the street.
   Look for its next stop and remaining distance. Click **Show full route**
   to see both terminals. Search **Naya Baneshwar** and use **Where to
   board** to check the next stop in each direction. Close that panel. Click
   **Where to? → Koteshwor** to find vehicles without using a line code.
   Check the departure and arrival estimates, then open one to follow it.
5. Open **Routes → Coverage → East → Nagarkot** to check the minibus to
   Suryabinayak. For a west-to-east trip, open **Routes → Coverage → West
   → Pipalmod**, then **Where to? → All stops → Banepa Tindobato**.
   Select a change on the map to open the next ride. **Back** returns to
   the trip. If the list fills the screen, choose **Show map**.
6. Choose **Sign in → Try demo operator → Routes**. Open B1 to inspect
   the stops, reverse the list and check how many buses are live. Register
   a test vehicle with **Add vehicle**. Choose **Set up GPS → Pair sender →
   Get pairing code**, then open the `/tracker` link on this computer.
   Enter the ten digits and choose **Pair device**. Verify the assignment
   and choose **Cancel and disconnect** to finish
   without sharing any location. A standalone GPS unit must send the HTTPS
   reports described in `docs/devices.md`. Plugging a USB receiver into the
   PC alone does not link it to a vehicle.
7. Return to the console and press **Ctrl+C** when finished.

The executable contains the map, website and simulator. It binds only to
this PC, ignores deployment settings and keeps its database in memory.
Demo accounts and changes disappear when it stops. Use test data. Anyone
with access to this local service can open the demo operator. Keep it private.

## Use a phone

For everyday use, open the operator's trusted HTTPS address on your phone.
For setup see `docs/deployment.md` inside `source.zip`. `127.0.0.1` points
to the device you're holding. Never expose the passwordless demo on a network.

Open the map without signing in. Drag the handle up for more departures
and down for the map. Tap **नेपाली** for Nepali. Times use Nepal time
even if your phone is set to another time zone. On the departure board,
**Due** means less than 35 seconds by the latest estimate. A vehicle may have
left since its last GPS report. Check the sign and board only when
the vehicle stops at the designated point. Tap **Simulation** at the top
of the map to read how the estimates work.

1. **Find a ride from your stop.** Pick a stop or use **Nearest stop**.
   Select **Where to?** to see direct rides. **All stops** includes trips
   that need a change.
2. **Find where to board.** Choose **Plan trip → Where to?** and enter
   **Naya Baneshwar** first. Tap **Babar Mahal** to compare five routes.
   Open a B12 towards Banepa Tindobato if one has a time. After the estimated departure,
   the boarding instruction clears. **Get off at New Baneshwor** stays
   while the bus is still heading there and reporting. An open **Where to
   board** guide asks you to **Check departures** if the time expires
   or the signal is lost.
3. **Compare buses on the way back.** Tap **Back → Swap stops**. Open
   **Where to board** on B12. Look for the Ratna Park sign and Buddhanagar
   as the next stop. Close the guide and open a departure. Scroll to
   **Vehicles**. Choose another bus marked **Board at New Baneshwor**.
   The name and times change. **Get off at Babar Mahal** stays on the card.
4. **Change vehicles.** Try **Sankhu → Aakashdhara** with **All stops**.
   Tap **Chabahil** on the map to preview the planned M6 connection.
   Tap **Back** for the full trip. Once you're at Chabahil and ready to
   board, tap **Rides from here** (**यहाँबाट जाने सवारी**) on the B8 card
   or beside the change in the trip list. This searches from now. Using
   it earlier can show a microbus that leaves before you arrive. If only
   **First ride to Chabahil** has times, its estimates and fare cover the
   first ride alone. Check onward service before boarding.

**Off route. Predictions paused.** A pause symbol replaces the arrow
at the last reported position. If you picked a ride, the route sign
still shows your intended direction. Otherwise you’ll see **Direction
unknown** and both terminals.

**Checking GPS…** Wait for the update when you switch back to Aayo,
reconnect or return from a suggestion. If the bus is off route, says
**Signal delayed** or shows **Vehicle signal unavailable**, tap **Other
departures** when offered. To see the list yourself, scroll down to
**Vehicles** beside **Stops**. Choose a bus marked **Board at** your stop.
Another bus on the same route may already have passed you. Use **Back**
to compare other routes.

**Offline.** On a stable HTTPS address, open **Saved → Offline map** and download
before travel. The Windows demo changes its port between launches, so its
download won't follow you to a new address. **View stops** still shows
where a route goes. Without a recent position, Aayo cannot tell you when
a vehicle will come. Updates resume when the browser reconnects. If you're
online and the feed fails, tap **Retry**, or tap **Offline → Retry vehicle
updates** if you’ve closed the warning.

### Sender and passenger tools

- **Authorized sender:** while parked, scan the operator's sender QR or open
  `/tracker`. Enter the code privately and verify the vehicle and route.
  **Start sharing** makes the position public. Keep the screen on and the
  page visible. Use **Stop sharing** when finished. If the phone was
  offline, ask the operator to disable its device record. In `source.zip`,
  `Aayo/docs/tracker.md` covers the driver's steps and `Aayo/docs/devices.md`
  covers operator setup and shutdown in English and Nepali.
- **Passenger suggestion:** if the driver or office has opted in, use the
  vehicle's **Leave a private suggestion** link or scan the sign inside it.
  Check the vehicle and recipient before sending. If you came from a ride,
  **Back to vehicle** returns to that ride. See `docs/suggestions.md`.

### Rider guide in Nepali

**यो परीक्षणका लागि बनाइएको नमुना हो।** वास्तविक यात्रा गर्नुअघि मार्ग,
चढ्ने ठाउँ, समय र भाडा सञ्चालकसँग पक्का गर्नुहोस्। तोकिएको बिसौनीमा
गाडी रोकिएपछि मात्र चढ्नुहोस्।

नक्सा खोलेर माथि **नेपाली** थिच्नुहोस्। बिसौनीको नामबाट गाडी खोज्न
खाता खोल्न वा आफ्नो स्थान दिनुपर्दैन। **अब छुट्ने सवारी** मा **आउँदै** देखिएमा गाडी छुट्न
३५ सेकेन्डभन्दा कम समय बाँकी रहेको अनुमान हो। पछिल्लो विवरण आएपछि
गाडी छुटिसकेको पनि हुन सक्छ। समय कसरी अनुमान गरिन्छ भनेर हेर्न
माथि **सिमुलेसन** थिच्नुहोस्।

1. **मेरो बिसौनीबाट कुन गाडी जान्छ?** खोजीमा **कोटेश्वर** छान्नुहोस्।
   **कहाँसम्म? → तीनकुने** थिच्नुहोस्। छवटा सिधा मार्गका गाडी,
   छुट्ने समय र भाडा तुलना गर्नुहोस्।
2. **नयाँ बानेश्वर पुग्न कहाँ चढ्ने?** **योजना → कहाँसम्म?** मा
   **नयाँ बानेश्वर** खोज्नुहोस्। **सिधा** को सूचीबाट **बबरमहल** छान्नुहोस्।
   B12 को **कहाँ चढ्ने?** थिच्नुहोस्। बनेपा तीनदोबाटो जाने बसमा
   बबरमहलपछि बुद्धनगर आउँछ। त्यसपछि नयाँ बानेश्वरमा ओर्लनुहोस्।
   विवरण बन्द गरेर सूचीबाट गाडी छान्दा नक्सामा त्यसको स्थान देखिन्छ।
   **प्रस्थान समय फेरि हेर्नुहोस्** देखिएमा सूचीमा फर्केर समय जाँच्नुहोस्।
   फर्कने बेला **पछाडि** थिचेर दुवै बिसौनी साट्नुहोस्। रत्नपार्क जाने
   B12 बस छानेर **सवारीहरू** थिच्नुहोस्। **चढ्ने बिसौनी नयाँ बानेश्वर**
   लेखिएका बसहरूको छुट्ने समय तुलना गर्नुहोस्। तीमध्ये अर्को बस छान्दा
   पनि **ओर्लने बिसौनी बबरमहल** उही रहन्छ।
3. **गाडी फेर्नुपरे के गर्ने?** **योजना → सुरु बिसौनी** मा **साँखु**
   छान्नुहोस्। **सबै बिसौनीहरू** थिचेर **आकाशधारा** छान्नुहोस्।
   B8 बस चाबहिलसम्म जान्छ। अर्को गाडीको समय हेर्न नक्सामा **चाबहिल**
   थिच्नुहोस्। पूरै यात्रा हेर्न **पछाडि** थिच्नुहोस्। चाबहिल पुगेर चढ्न तयार
   भएपछि **यहाँबाट जाने सवारी** थिच्नुहोस्। यसले अहिलेदेखि छुट्ने गाडी
   देखाउँछ। पहिले नै थिच्दा तपाईं पुग्नुअघि छुट्ने गाडी पनि देखिन सक्छ।
   आकाशधारा जाने M6 माइक्रोबस छान्नुहोस्।
   सबै गाडीको समय उपलब्ध नभए **चाबहिलसम्मको पहिलो सवारी** देखिन सक्छ।
   त्यसमा चाबहिलसम्मको समय र भाडा मात्र देखिन्छ। चढ्नुअघि चाबहिलबाट
   अर्को गाडी पाइन्छ कि पाइँदैन पक्का गर्नुहोस्।
4. **गाडी कहाँसम्म पुग्छ?** **मार्ग → पहुँच** मा **पूर्व → नगरकोट**
   वा **पश्चिम → पीपलमोड** छान्नुहोस्। नक्सामा सडक अगाडि गए पनि
   गाडी अन्तिम बिसौनीभन्दा पर नजान सक्छ।
5. **सुझाव कसले पढ्छ?** गाडीको विवरणमा **निजी सुझाव दिनुहोस्**
   देखिएमा गाडीको नाम र सुझाव पाउने व्यक्ति वा कार्यालय जाँच्नुहोस्।
   सुझाव सहमति दिएको चालक वा तोकिएको कार्यालयमध्ये एकै ठाउँमा जान्छ।
   यो सार्वजनिक हुँदैन। नाम, फोन नम्बर वा ठेगाना नलेख्नुहोस्। सुझाव
   पठाएपछि **सवारीमा फर्कनुहोस्** थिचेर छानेको गाडी फेरि हेर्नुहोस्।

**मार्ग बाहिर। समय उपलब्ध छैन।** देखिँदा नक्सामा गाडीको पछिल्लो स्थानमा
तीरको सट्टा रोकेको चिह्न देखिन्छ। यात्रा छान्नुभएको छ भने माथि त्यही दिशाको
अन्तिम बिसौनी देखिन्छ। नत्र **दिशा खुलेको छैन** र मार्गका दुवै छेउका
बिसौनी देखिन्छन्।

अर्को एपबाट फर्कँदा, इन्टरनेट फेरि जोडिँदा वा सुझाव पठाएर फर्कँदा
**जीपीएस जाँच्दैछौँ…** देखिएमा एकछिन पर्खनुहोस्। गाडी मार्गबाहिर भएमा,
पछिल्लो स्थान मात्र देखिएमा वा **सवारीको स्थान उपलब्ध छैन** भनेमा
**अरू सवारी हेर्नुहोस्** विकल्प छ भने थिच्नुहोस्। सूची हेर्न तल
**बिसौनीहरू** छेउमा रहेको **सवारीहरू** थिच्नुहोस्। एउटै मार्गको अर्को गाडीले
तपाईंको बिसौनी पार गरिसकेको हुन सक्छ। **चढ्ने बिसौनी** सँगै आफ्नो
बिसौनीको नाम जाँच्नुहोस्। नभेटिए **पछाडि** थिचेर अरू मार्ग हेर्नुहोस्।

**अफलाइन** देखिए पनि मार्गको सूची खुलिसकेको छ भने **बिसौनी हेर्नुहोस्**
थिचेर गाडी कहाँ जान्छ हेर्न सकिन्छ। ताजा विवरण नआएसम्म गाडी आउने समय
थाहा हुँदैन। **पुनः** थिच्नुहोस्। सूचना बन्द गरिसक्नुभएको छ भने
**अफलाइन → सवारीको विवरण फेरि खोज्नुहोस्** थिच्नुहोस्।

**चालकका लागि:** `source.zip` भित्र `Aayo/docs/tracker.md` खोल्नुहोस्।
स्थान पठाउन रोक्ने र निजी सुझाव लिने वा नलिने तरिका नेपालीमा छ।

**सञ्चालकका लागि:** `source.zip` भित्र `Aayo/docs/devices.md` खोल्नुहोस्।
**Operator guide in Nepali** मा गाडी दर्ता गर्ने, फोन जोड्ने र उपकरण
निष्क्रिय पार्ने तरिका छ।

### Try the demo on Android over USB

For a quick preview on the PC, open the demo in Edge, press **F12**, then
**Ctrl+Shift+M** and pick a phone size. To use an Android touchscreen with
the same simulated fleet, Chrome can connect the two devices by USB.
Use only your own trusted test phone and PC. USB debugging gives the PC
control of the phone. Other apps on the phone can also reach the demo.

1. Leave the demo running. Note the number after `127.0.0.1:` in its
   window. This example uses `38723`; substitute your number throughout.
2. Enable USB debugging in Android Developer options. Connect a data cable,
   unlock the phone, open Chrome and approve the prompt for this PC only.
3. Open `chrome://inspect/#devices` in **Chrome on the PC**. Check
   **Discover USB devices**. When the phone appears, click **Port forwarding**.
4. Set **Port** to `38723` and **IP address and port** to `127.0.0.1:38723`.
   Use only this mapping. Check **Enable port forwarding** and click **Done**.
5. In **Chrome on the phone**, open `http://127.0.0.1:38723/`. Try **Watch
   a bus** or **Routes → Coverage → East → Nagarkot**. To test pairing,
   get a code on the PC and open `/tracker` at the same address on the
   phone. Choose **Cancel and disconnect** after checking the vehicle.
   No location permission is needed for this exercise.
6. Close the demo tabs, remove the mapping, stop Aayo, unplug the phone
   and disable USB debugging. Revoke the debugging authorization if needed.

If the phone does not appear, see Chrome's
[USB troubleshooting](https://developer.chrome.com/docs/devtools/remote-debugging/)
and [port forwarding guide](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/).
The local test used an Android emulator and the same forwarding protocol.
The Windows USB driver, cable and physical phone still need a hands-on test.

## Verify or rebuild

Git selects the committed sources for `source.zip` and records file times
in UTC so a local time zone change won't alter the ZIP. The workflow uses
`Bun.Archive` to extract them and check every file against the checkout.
It builds the demo twice on one runner, checks that both files match,
tests the demo in Edge, then creates and verifies the nine entries in
`Aayo-Windows-x64.zip`. The build log prints the SHA-256 of
`Aayo-Demo.exe`. Compare it with
`Get-FileHash .\Aayo-Demo.exe` in PowerShell. Use the checksum from the run
that produced your download. Artifacts expire after 14 days.
For a local build extract `source.zip`, open the `Aayo` folder in a terminal
and install Bun 1.5.0 and Node.js 24. Then run:

```powershell
bun install --frozen-lockfile
bun run build:portable
bun run smoke:portable --browser
.\dist\Aayo-Demo.exe
```

The browser check uses Edge. `Aayo-Demo.exe --no-browser` leaves the
browser closed. Bun's experimental ahead-of-time compiler targets the system
it runs on. Build the Windows version on Windows. Before compilation the
build resets the generated website files' timestamps to 1 January 2000 UTC
because Bun embeds them in the executable. Compare repeat builds in the
same directory. AOT binaries can include absolute source paths, so a
different build directory, OS or toolchain can change the checksum.
For a persistent database or a custom route catalogue, use the separate
server in `README.md`.

## Data and software

The 530 simulated vehicles use 42 illustrative pilot routes. 307 send GPS.
Try B20 to Panauti without GPS and B21 to Dhulikhel with partial coverage.
Open **Recent traffic** for road conditions where available. See **Routes**
for fare rules and the route correction form. The fleet
size is based on a 2012 estimate. Check local service,
fares and boarding points with an operator before travelling.

Map and pilot geographic data © OpenStreetMap contributors, ODbL 1.0.
https://www.openstreetmap.org/copyright
https://opendatacommons.org/licenses/odbl/1-0/

The Simulation panel links to map and route downloads. The archive contains
the source for this build, browser and font notices, Hono and Zod licenses
and Bun notices with upstream rebuild and relinking instructions. Bun source:
https://github.com/oven-sh/bun/tree/bun-v1.5.0

The [Aayo Evaluation License](../LICENSE) is also included as `Aayo-LICENSE.txt`.
You may try the unchanged build locally for private evaluation. Ask for
written permission before modifying, redistributing, hosting or reusing
the application. Keep the build and notices together. Third-party terms
and the ODbL continue to apply separately.
https://github.com/shreeyam-01/GPS_with_database/issues
