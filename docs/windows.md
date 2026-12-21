# Aayo on Windows

## Watch a bus

1. Download **Aayo-Windows-x64** from the matching successful **Verify Aayo**
   run on GitHub Actions. Sign in to GitHub to download a build artifact.
   Right-click the zip and choose **Extract All**.
2. Double-click **Aayo-Demo.exe** on a 64-bit Intel or AMD Windows PC. No
   installer, Bun, database, GPS receiver or administrator account is needed.
   This review build is unsigned. Only run a build you trust. If your device
   blocks it, follow your organisation's policy or build from source below.
3. Keep the console window open. If the browser doesn't open, copy the
   address starting with `http://127.0.0.1:` from that window into Edge.
   Aayo chooses an available port each time.
4. At Ratna Park click **Watch a bus**. The arrow follows the street.
   Look for its next stop and remaining distance. Click **Show full route**
   to see the route in both directions. Search **Naya Baneshwar** and use
   **Where to board** for the next landmark in each direction. Click
   **Where to? → Koteshwor** to find vehicles without using a line code.
   Check the departure and arrival estimates, then open one to follow it.
5. Open **Routes → Coverage**. Choose **East → Nagarkot** to check the
   minibus to Suryabinayak. Try **West → Pipalmod** for a bus to Kalanki.
   **Plan trip** shows where to change between those routes.
6. Choose **Sign in → Try demo operator → Routes**. Open B1 to inspect
   the stops, reverse the list and check how many buses are live. Register
   a test vehicle with **Add vehicle**. Choose **Set up GPS → Get pairing
   code**, then open the `/tracker` link on this computer and enter the
   ten digits. Verify the assignment and **Cancel and disconnect** to finish
   without sharing any location. Return to the console and press **Ctrl+C**
   when finished.

The executable contains the map, website and simulator. It binds only to
this PC, ignores deployment settings and keeps its database in memory.
Demo accounts and changes disappear when it stops. Use test data. Anyone
with access to this local service can open the demo operator. Keep it private.

## Use a phone

`127.0.0.1` always means the device you're using. On a phone that address
points to the phone itself. To view the map on another device use a private
HTTPS installation of the server, as described in `docs/deployment.md`.
Never forward the passwordless demo to a network. Riders can use the map
without an account. The `/tracker` page is for authorized vehicle senders;
their locations are public to people who can reach that service.

## Verify or rebuild

The matching workflow prints the SHA-256 of `Aayo-Demo.exe`. Compare it with
`Get-FileHash .\Aayo-Demo.exe` in PowerShell. Artifacts expire after 14 days.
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
it runs on. Build the Windows version on Windows. For a persistent database
or a custom route catalogue use the separate server in `README.md`.

## Data and software

The 530 simulated vehicles use 40 illustrative pilot routes. The fleet
size is based on a 2012 estimate. Check local service,
fares and boarding points with an operator before travelling.

Map and pilot geographic data © OpenStreetMap contributors, ODbL 1.0.
https://www.openstreetmap.org/copyright
https://opendatacommons.org/licenses/odbl/1-0/

The Simulation panel links to map and route downloads. The archive contains
the source for this build, browser and font notices, Hono and Zod licenses
and Bun notices with upstream rebuild and relinking instructions. Bun source:
https://github.com/oven-sh/bun/tree/bun-v1.5.0
The application repository has no declared code license. Keep the review
build and notices together.
