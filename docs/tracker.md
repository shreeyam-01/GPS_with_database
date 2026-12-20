# Mounted phone GPS

Use a dedicated, authorized fleet phone. In the operator portal create a vehicle on its route, then create an enabled device assigned to that vehicle. Give its ID and one-time device token privately to the operator of the mounted phone. Rotate a lost token. Never put it in a URL or save it in the browser.

While parked, open `/tracker` on the same HTTPS site (localhost also works for development). Enter the ID and token, select **Start sharing**, and allow precise location. Keep the phone powered, the screen unlocked and the page visible. Check **Last accepted** before relying on the feed. Stop before leaving service. Hiding the page or locking the phone ends the session; enter the token again to restart.

The browser supplies location and may use sources besides GPS. Aayo sends the device ID, coordinates, reading time, speed and heading to `/api/telemetry` at most once every five seconds. Only fresh readings within the Kathmandu service area with reported accuracy of 30 m or better qualify. Missing motion data needs two readings showing movement beyond their uncertainty. A stopped vehicle may reuse a known bearing. Updates can pause while stationary, indoors or offline; there is no background queue.

Anyone can see the vehicle location. Stopping cannot recall a delivered reading: the last location can remain public for five minutes. The server keeps the latest fix per device until replaced or removed by its [24-hour cleanup policy](maintenance.md). The sender keeps the token only in memory during sharing. Ordinary riders do not need this page or location permission.
