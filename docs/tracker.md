# Mounted phone GPS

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
   **Pair device** within five minutes. This replaces the previous sender,
   revokes its hardware token and removes its last fix.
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

**Use a device token** is for an authorized sender with a long-term token.
Enter the device ID and token and choose **Check assignment**. The same
confirmation and foreground requirements apply. Stopping clears this
browser's copy. The hardware token stays valid until revoked. Rotate any
exposed token. Never put a credential in a URL or save it in the browser.

## Readings and privacy

The browser supplies location and may use sources besides GPS. Aayo sends
the device ID, coordinates, reading time, speed and heading to
`/api/telemetry` at most once every five seconds. Only fresh readings within
the Kathmandu service area with reported accuracy of 30 m or better
qualify. Missing motion data needs two readings showing movement beyond
their uncertainty.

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
