// The download screen is the only writer. A new worker can still reopen the
// previous download; never discard a working map during automatic activation.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
const base = new URL("./", self.location.href).pathname;
const project = base !== "/";

async function saved(path) {
  try {
    const record = await caches.match(`${base}offline.json`, {
      cacheName: project ? "aayo-pages-v1" : "aayo-offline-v1",
    });
    if (!record) return;
    const { cache } = await record.json();
    return await caches.match(path, { cacheName: cache });
  } catch {
    // The browser may deny or evict storage between reads.
  }
}

async function fresh(request, fallback) {
  try {
    const response = await fetch(request, { signal: AbortSignal.timeout(5000) });
    if (response.ok) return response;
    return (await saved(fallback)) ?? response;
  } catch (error) {
    const response = await saved(fallback);
    if (response) return response;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (
    request.method !== "GET" ||
    request.headers.has("authorization") ||
    request.headers.has("x-aayo-download") ||
    request.headers.has("range")
  )
    return;
  const { origin, pathname, search } = new URL(request.url);
  if (origin !== self.location.origin || !pathname.startsWith(base)) return;

  if (request.mode === "navigate") {
    // Never use a trip URL, a query parameter or a private page as a cache key.
    const page = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
    if (project && pathname === `${base}app.html`) event.respondWith(fresh(request, pathname));
    else if (["/", "/routes", "/plan", "/saved", "/offline", "/fares"].includes(page))
      event.respondWith(fresh(request, "/index.html"));
  } else if (
    !search &&
    pathname === (project ? `${base}network.json` : "/api/network") &&
    request.credentials === "omit"
  ) {
    event.respondWith(fresh(request, pathname));
  } else if (!search && (pathname.startsWith(`${base}assets/`) || pathname === `${base}aayo.svg`)) {
    event.respondWith(saved(pathname).then((response) => response ?? fetch(request)));
  }
});
