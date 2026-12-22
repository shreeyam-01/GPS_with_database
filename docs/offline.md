# Offline routes and map

While connected, open **Saved → Offline map** (सुरक्षित → अफलाइन नक्सा)
or go to `/offline`. Choose **Download routes and map** and keep the page
open until **Ready offline** appears. The download includes all public routes,
stops, route shapes, both languages and the entire [Valley street map](geography.md).
No sign-in is required.

Bookmark `/plan` or a public trip link. Use the same browser, profile and site
address to reopen it. Try a normal reload in airplane mode before travelling.
You can also open `/`, `/?stop=lagankhel`, `/routes`, `/saved` or `/offline`.
**Save trip on device** keeps up to 20 ordered stop pairs in local storage,
visible to everyone using this browser profile, even after sign-out.
Use **Saved → Remove** to forget a pair. No vehicle or arrival time is saved. Nearby
stops use the device's location with permission. Finding a fix can take
longer without connectivity. Choose a stop manually if GPS is unavailable.

Live vehicle positions, departures, account data, feedback and sender tools
require a connection. A downloaded route may have changed since you saved it.
Check the download date and route version before travelling. **Update download**
replaces the whole package; **Remove download** asks for confirmation and
removes the package and worker for this site. It leaves bookmarks and other
site settings alone. An already open page may still show its in-memory data.

## Storage and updates

- Space needed is the uncompressed file size in decimal MB. The browser may
  use more for metadata. Available space is a browser estimate when provided.
  During an update the previous copy stays in place until the new one is ready.
- A cancelled, interrupted or failed update leaves the previous complete copy
  selected. If the site changed during the download, reload online and retry.
  If space runs out, free storage first. Browsers can evict site data; private
  windows may discard it when closed. Revisit `/offline` to check the files.
- The worker reads the network first for public rider navigation and the public
  catalogue. If unavailable, it returns the saved shell or catalogue. The
  catalogue fallback carries `X-Aayo-Offline: 1`. Only an explicit download
  changes the stored version. Hashed assets can be read directly from the
  selected copy. A return to connectivity lets the app read current data.

## Deployment and checks

Use the built site (`bun run demo` locally) over HTTPS or a loopback origin
such as `http://localhost:3000`. Keep the hostname **and port** stable.
The development server with hot module replacement does not offer downloads.
The browser needs service workers, Cache Storage, Web Locks and Web Crypto.
Serve the app from the origin root. Deploy `/offline-worker.js`, `/offline.json`,
the HTML and all hashed assets together. Preserve revalidation on the worker
and manifest. Avoid proxy transformations of JS, CSS or HTML that would change
decoded bytes.

The Vite plugin lists the rider and download screen's static dependencies,
fonts, icon, map indexes and tiles. It records byte counts and SHA-256 hashes.
The screen fetches these and `/api/network` without credentials, referrer or
redirects. It compares the catalogue with the public data in use, checks every
file and publishes the new cache with a single pointer write. A browser lock
serializes updates and removals across tabs. The next update or removal clears
any abandoned staging caches.

The worker never adds visited URLs to storage. Deep links use the same
`/index.html` key. Trip parameters, location, live responses, sessions, sender
keys, authenticated requests and private pages are outside the download.
Ordinary browser history and existing guest preferences remain separate.

After building the web and server, run `bun run test:e2e e2e/offline.spec.ts`.
The test disconnects a local origin as well as the browser so service worker
fetches cannot silently reach the server.
