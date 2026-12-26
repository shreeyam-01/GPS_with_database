# Mounted phone GPS

[Driver guide](#driver-guide) · [चालकका लागि नेपालीमा](#driver-guide-in-nepali) ·
[Readings and privacy](#readings-and-privacy)

Use a dedicated, authorized fleet phone. Set it up and check it **while parked**.
Riders can see a vehicle's position without an account. Riders do not need
this page or location permission.

1. The [operator](devices.md#bring-a-vehicle-online) assigns the vehicle to its
   route and gives you a private ten-digit code. Open `/tracker` on the
   operator's HTTPS site, or use the phone camera to scan the sender page
   address. Verify the site address before entering anything. You need no
   operator password. A PC's `127.0.0.1` address is local to that PC. For
   a simulation with GPS off, see the [Android USB walkthrough](windows.md#try-the-demo-on-android-over-usb).
2. Choose **नेपाली** for Nepali. Enter the digits, including any leading zeroes.
   Both `0123456789` and `०१२३४५६७८९` work, with or without spaces. Select
   **Pair device** or press Enter within five minutes. This replaces the
   previous sender, revokes its hardware token and removes its last fix.
3. Check the vehicle name, both IDs, type, route code and terminals. GPS is
   still off. If anything is wrong, use **Cancel and disconnect** and contact
   the operator. Otherwise select **Start sharing** and allow precise location.
4. Keep the phone powered and the screen visible and unlocked. While parked
   you may see **Waiting for movement to confirm direction…**. Leave the
   phone alone while driving. Have the operator check for the first update.
   **Last accepted** shows the time in Nepal, including seconds, when the
   phone received confirmation.
5. Use **Stop sharing** before leaving service. Hiding the tab or locking
   the screen stops sharing.
   A paired sender needs a new code after disconnecting, after a server
   restart or at the latest after 12 hours.

**Changing the route or skipping stops?** Have the operator
[suspend reporting](devices.md#when-a-vehicle-will-skip-stops) before
the diversion. The phone can still show **Location accepted** when the
vehicle is off route. This only confirms delivery of a reading.
If you see **Access ended**, leave the phone alone until parked.
Check the assignment with the operator and use a new code to resume.

If the fleet uses [mutual TLS for hardware](deployment.md#mutual-tls-for-gps-hardware),
the browser offers pairing only. Request a code from the operator.
On other installations, **Use a device token** is for an authorized
sender with a long-term token.
Enter the device ID, press Enter to move to the token, then choose
**Check assignment** or press Enter again. A format error returns to
the field to correct. Re-enter the token after each attempt. The same
confirmation and foreground requirements apply. Stopping clears this
browser's copy. The hardware token stays valid until revoked. Rotate any
exposed token. Never put a credential in a URL or save it in the browser.

## Readings and privacy

The browser supplies location and may use sources besides GPS. Aayo sends
the device ID, coordinates, reported accuracy, reading time, speed and heading to
`/api/telemetry` at most once every five seconds. Only fresh readings within
the Kathmandu service area with reported accuracy of 30 m or better
qualify. Missing motion data needs two readings showing movement beyond
their uncertainty. If the server rejects a weak reading or implausible jump,
the sender discards the sample and waits for reliable motion again.

At zero speed a phone may report a heading of 0° even when the vehicle
arrived from the north. The sender waits for movement to establish the
course. During a stop it keeps that course while usable readings continue
at most 45 seconds apart. After a longer gap, it waits for movement again.
Updates can pause while stationary, indoors or offline. There is no
background queue.

The last delivered position can stay public for five minutes. The server
keeps the latest fix per device until replaced or removed by its
[24-hour cleanup policy](maintenance.md). The sender keeps the key only
in memory, binds each update to the confirmed assignment and requests
[revocation](devices.md#pairing-protocol) of a temporary key on disconnect.
If offline or the browser closes abruptly, that request may never arrive.
Disable the device in the operator portal to revoke access immediately.

## Driver guide

**Set up while parked. Leave the phone alone while driving.** Before fitting
GPS, agree with the operator on the route, service hours, who can stop the
feed and whom to call if anything looks wrong.

### What can passengers see?

Anyone can see the vehicle name and ID, route, location, speed, direction
and reading time. Others can save public readings. Ask the operator to use
a vehicle label without your name or phone number.

### How do I start?

Use the fleet phone. Open the operator's verified HTTPS address ending in
`/tracker`. Enter the private ten-digit code within five minutes and tap
**Pair device**. This replaces the previous sender. Check the vehicle and
route. If wrong, tap **Cancel and disconnect**. If correct, tap **Start
sharing** and allow precise location. Keep the phone powered and this page visible.

### How do I stop?

Park and tap **Stop sharing** before leaving service. Hiding the page also
stops sharing. The last position can stay public for five minutes. Ask the
operator to disable the device if you stop offline, updates continue or
you will skip stops. Pair again while parked before resuming service.
For a separate GPS unit, follow the operator's shutdown procedure.

### Who reads passenger suggestions?

GPS works without an inbox. One driver or one designated office can opt
in. There are no public comments, scores or rankings. On your own device,
sign in at `/inbox` in a regular browser window. Share only your username
with the operator. In **Suggestion inbox**, check the vehicle and choose
**Decline** or **Accept on this device**. Only this browser can open the
notes. Clearing its data can make them unreadable.

### What happens when I hand over the vehicle?

Read notes only while parked. To stop receiving new ones, choose
**Disconnect vehicle** then **Confirm disconnect** in the inbox. Ask the
operator to remove the old sign. The inbox and GPS have separate controls.
On the same phone, leaving the sender page stops location sharing.

## Driver guide in Nepali

**गाडी सुरक्षित ठाउँमा रोकेर मात्र फोन चलाउनुहोस्।** जीपीएस जडान गर्नुअघि
सञ्चालकसँग मार्ग र सेवा समय पक्का गर्नुहोस्। स्थान पठाउन कसले रोक्न सक्छ
र समस्या परे कसलाई सम्पर्क गर्ने भनेर सोध्नुहोस्।

### यात्रुले के देख्छन्?

गाडीको नाम, आईडी, मार्ग, स्थान, गति, दिशा र स्थान लिएको समय सबैले देख्न
सक्छन्। अरूले यो जानकारी सुरक्षित राख्न पनि सक्छन्। गाडीको सार्वजनिक
विवरणमा आफ्नो नाम वा फोन नम्बर नराख्न सञ्चालकलाई भन्नुहोस्।

### स्थान कसरी पठाउने?

सञ्चालकले दिएको गाडीको फोनमा आधिकारिक HTTPS ठेगानाको अन्त्यमा
`/tracker` भएको पृष्ठ खोल्नुहोस्। पाँच मिनेटभित्र दस अङ्कको निजी कोड
हालेर **उपकरण जोड्नुहोस्** थिच्नुहोस्। यसले पुरानो प्रेषक हटाउँछ। गाडी
वा मार्ग नमिलेमा **रद्द गरेर छुट्याउनुहोस्** थिच्नुहोस्। मिलेमा
**पठाउन सुरु गर्नुहोस्** थिचेर सही स्थान प्रयोग गर्ने अनुमति दिनुहोस्।
फोन चार्जमा राख्नुहोस् र पृष्ठ खुला राख्नुहोस्।

### स्थान पठाउन कसरी रोक्ने?

गाडी रोकेर **पठाउन रोक्नुहोस्** थिच्नुहोस्। पृष्ठ लुक्दा पनि स्थान पठाउन
रोकिन्छ। अन्तिम स्थान पाँच मिनेटसम्म देखिन सक्छ। रोक्दा इन्टरनेट थिएन,
अझै स्थान गइरहेको छ वा केही बिसौनी छाड्ने भए सञ्चालकलाई उपकरण बन्द
गर्न भन्नुहोस्। सेवा फेरि सुरु गर्दा गाडी रोकेर नयाँ कोडले फोन जोड्नुहोस्।
छुट्टै जीपीएस भए सञ्चालकको निर्देशन पालना गर्नुहोस्।

### यात्रुको सुझाव कसले पढ्छ?

सुझाव नलिए पनि जीपीएस चल्छ। सुझाव सहमति दिएको चालक वा तोकिएको
कार्यालयमध्ये एकै ठाउँमा जान्छ। सार्वजनिक टिप्पणी, अङ्क वा श्रेणी हुँदैन।
आफ्नै उपकरणमा ब्राउजरको सामान्य विन्डो खोलेर `/inbox` मा साइन इन गर्नुहोस्।
सञ्चालकलाई प्रयोगकर्ता नाम मात्र दिनुहोस्। **सुझाव पेटिका** मा गाडी जाँचेर
**अस्वीकार गर्नुहोस्** वा **यही उपकरणमा स्वीकार गर्नुहोस्** छान्नुहोस्।
सुझाव यही ब्राउजरमा मात्र पढ्न मिल्छ। साइटका डाटा मेट्दा पुराना सुझाव
पढ्न नसकिन सक्छ।

### गाडीको जिम्मेवारी अरूलाई दिँदा के गर्ने?

गाडी रोकेको बेला मात्र सुझाव पढ्नुहोस्। नयाँ सुझाव लिन बन्द गर्न पेटिकामा
**सवारीसँगको सम्बन्ध हटाउनुहोस्** अनि **सम्बन्ध हटाउने पुष्टि गर्नुहोस्**
थिच्नुहोस्। पुरानो सूचना पाटी हटाउन सञ्चालकलाई भन्नुहोस्। सुझाव र जीपीएसका
सेटिङ छुट्टाछुट्टै छन्। एउटै फोनमा प्रेषकको पृष्ठ छोड्दा स्थान पठाउन रोकिन्छ।
