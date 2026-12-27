# Web decisions: rider search, live positions and API types

**27 December 2026 · Keep the React SPA, pre-render public guides and use
HTTPS JSON in browsers.** Native trackers can also stream over gRPC. The
[Go trials](architecture.md#where-go-fits) varied the sender. Keep Bun and
[one SQLite writer](../backend/src/telemetry.ts) unless a
[host trial](capacity.md#checks-on-the-intended-host) identifies a server bottleneck.

## Where to render and search

- **Public guides.** [Hono](../backend/src/website.ts) renders `/about`
  and `/ne` once at startup. Both list routes without JavaScript. If search
  engines need individual stops or routes, generate bilingual pages from
  the catalogue. Exclude trip queries, accounts and live estimates.
- **Interactive trips.** [TanStack Router](../frontend/src/main.tsx) validates
  URL selections and lazy-loads secondary screens. [Early queries](../frontend/src/queries.ts)
  overlap session, catalogue and fleet reads with the UI download.
  [Search](../frontend/src/rider/Search.tsx) matches stops, routes and live
  vehicles [locally in both languages](../frontend/src/search.ts). Typing sends
  no request. The [planner](../packages/transit/src/planner.ts) finds untimed
  trips without GPS. Only add a debounced, cancellable HTTPS lookup if riders
  need places outside the downloaded catalogue.
- **Static preview.** The [Pages build](../backend/src/pages.ts) exports
  guides, `network.json`, `services.json` and `app.html` with hash navigation.
  A [per-tab worker](../frontend/src/preview.worker.ts) simulates movement.
  Shared GPS, accounts and operator writes require the service.

**Low-end phones.** Rendering 32 rows first cut median search opening from
399 to 38 ms in [throttled Chromium](performance.md#search) (4× CPU slowdown,
2,000 synthetic stops, no vehicles, 16 samples per variant). This experiment
did not compare SSR. On real handsets measure cold and repeat time to a usable board,
typing latency and memory during GPS updates. If matching dominates, try
indexing stop aliases or moving work to a worker. Trial
[selective SSR](https://tanstack.com/start/latest/docs/framework/react/guide/selective-ssr)
only if a public board needs fresh HTML. Require earlier usable results
including [hydration](https://react.dev/reference/react-dom/client/hydrateRoot),
without duplicate reads or stale estimates. Canvas and location still need the browser.

**Cache and privacy.** [Revalidate](../backend/src/responses.ts) HTML,
catalogue, service worker and manifest with ETags. Cache hashed `/assets/`
for a year on the same origin. The [90% byte hit rate](capacity.md#serving-immutable-assets-elsewhere)
was modeled. A [local empty cache](benchmarks/iterations.md#an-empty-nginx-cache)
only had to fill seven files for the repeated sample. Measure misses across
locations after releases and budget for downloads. Preserve
decoded bytes for the [opt-in offline copy](offline.md#storage-and-updates). The
[worker](../frontend/public/offline-worker.js) restores the public shell,
catalogue and map, excluding live and private data. Precise pins stay in memory;
[selected stops can sync](accounts.md). Links and tile requests can reveal
travel areas. Keep public reads free of cookies and referrers and omit
request details from [nginx](../deploy/nginx.conf) or [Caddy](../deploy/Caddyfile) logs.

## Which transport to use

**Rider reads: REST with incremental polling.** [Poll](../frontend/src/rider/network.tsx)
`GET /api/live` every five seconds while visible. Cancel on hide or disconnect.
Compare `networkVersion` with `version` from `GET /api/network`. On mismatch,
withhold positions and reload the catalogue. [Age fixes](../frontend/src/clock.ts)
even through outages. Stop predictions after 45 seconds or on diversion;
remove positions after five minutes.

The [server](../backend/src/feed.ts) shares a snapshot for up to one second
and keeps bases for eight seconds in memory. Live responses use `no-store`.
Plain GET returns `Snapshot`; `Aayo-Full: columns-v1` opts into `FeedFull`.
Echo a `v2-` `Aayo-Cursor` as `Aayo-Base` only with its complete, ordered
fleet. [Restore](../packages/transit/src/feed.ts) `FeedDelta` before filtering.
`Aayo-Delta: names-v1` lets a returning rider receive a same-route rename
even for a stationary vehicle. Accept a full replacement after an edit,
gap or restart, including `vehicles: []`.

At 2,000 devices, [60 mature frames](capacity.md#a-smaller-full-fleet)
averaged **65,131 / 46,968 / 17,131 Brotli bytes** for ordinary full,
compact full and delta. In [throttled Chromium](capacity.md#refreshing-a-visible-map),
median update GET duration fell from 367 to 179 ms. If a larger fleet
exhausts phone bandwidth, test smaller feeds while preserving vehicle
search and transfers outside the viewport.

**Push alternatives.** Server-sent events (SSE) deliver one-way updates.
At 300 devices [continuous gzip SSE](capacity.md#polling-versus-a-persistent-stream)
averaged 2,739 bytes/event, rising to 3,370 with a full restart each minute
versus about 3,190 for warm Brotli GET (body replay only). Revisit SSE if
long visible sessions dominate or withdrawals arrive too late. Test proxy
flushing, bounded queues, resume IDs, full fallback and suspension over TLS.
Native [EventSource](https://html.spec.whatwg.org/multipage/server-sent-events.html)
cannot set feed headers or omit same-origin cookies. Reserve
[WebSocket](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket)
for frequent two-way messages with explicit flow control.

**GPS uploads.** The [paired phone](../frontend/src/tracker/sender.ts)
sends `POST /api/telemetry` only in the foreground, with a bearer token,
quoted assignment `If-Match` and ISO `recordedAt`. `202` acknowledges
`accepted` or `duplicate`; `422` can signal poor accuracy or a jump.
[Retries](devices.md#delivery-and-retries) must preserve the original fix.
On the [mTLS GPS site](devices.md#grpc-for-a-native-tracker), use a device
token and try native `Track` for persistent connections (one device, one
outstanding fix, timestamped receipt), unary `Report` for RPC clients without
streaming, or JSON for frequent reconnects. The official
[gRPC-Web client](https://github.com/grpc/grpc-web#streaming-support) needs a
compatible endpoint or proxy and supports unary and server streaming only.
It cannot run bidirectional `Track`.

With [2,000 reused connections](capacity.md#gps-over-grpc-or-json), a Go
client exchanged about 345 bytes per fix and reply for JSON, 354 for unary
and 233 for streaming with defaults. [Fixed windows](capacity.md#flow-control-on-a-dedicated-tracker)
cut streaming to 142 bytes through Caddy. The [nginx comparison](benchmarks/nginx.md#individual-connections)
measured 177 bytes on a reused stream. Streams used more memory.
In a [separate trial](capacity.md#bun-and-go-gps-senders)
with 80 ms added round-trip delay, a fresh exchange took 168 ms p95 for JSON
and 250 ms for gRPC. Check reconnects,
battery and position age on the intended hardware.

## Keeping TypeScript and Go in sync

**Today:** [Zod](../backend/src/validation.ts) checks inputs.
[TanStack Query](https://tanstack.com/query/latest/docs/framework/react/guides/query-options)
infers types from query functions. It cannot verify JSON. The [admin helper](../frontend/src/admin/api.ts)
lets callers choose `T`; `restoreFeed` checks delta invariants but trusts
plain snapshots. [Hono RPC](https://hono.dev/docs/guides/rpc) relies on
TypeScript route inference, which stops at a Go handler.

**Worked example: [`GET /api/services`](../backend/src/api.ts).**
The [store](../backend/src/fleet.ts) returns `Roster` and the
[Pages export](../backend/src/pages.ts) uses `satisfies Roster`.
[ServiceDetails](../frontend/src/rider/ServiceDetails.tsx) passes either
response to [`readRoster`](../packages/transit/src/types.ts) as untrusted
JSON. The [contract tests](../frontend/src/roster.test.ts) cover empty and
malformed lists and mismatched catalogue versions. `gps` indicates an
enabled assignment even when the vehicle has no fresh fix. Apply the same
pattern to new response types before trusting them in the UI.

- **If Go serves HTTP:** make one reviewed
  [OpenAPI operation](https://spec.openapis.org/oas/v3.1.1.html#operation-object)
  authoritative per shared endpoint. Describe security, headers, statuses,
  errors, required fields and nullability. Generate Go interfaces and models
  with [oapi-codegen](https://github.com/oapi-codegen/oapi-codegen#strict-server)
  and a TypeScript [Orval fetch client](https://orval.dev/docs/guides/fetch).
  Replace duplicate wire types and [validate responses](https://orval.dev/docs/guides/client-with-zod). Reserve
  [generated Query hooks](https://orval.dev/docs/guides/react-query) for
  repetitive CRUD. Keep `queryOptions`, cancellation, preview and offline
  behavior in the app. Model live bodies with `oneOf` and keep the decoder
  responsible for matching bases and reconstructing rows.
- **Native RPC:** [telemetry.proto](../backend/src/telemetry.proto) owns
  `Fix` and `Receipt`. [Bun loads it dynamically](../backend/src/gps-protocol.ts)
  with handwritten types. Generate [Go stubs](https://grpc.io/docs/languages/go/quickstart/#regenerate-grpc-code)
  with a [Go import path mapping](https://protobuf.dev/reference/go/go-generated/#package)
  and Bun types with the installed [proto-loader generator](https://github.com/grpc/grpc-node/tree/master/packages/proto-loader#generating-typescript-types)
  (`--longs=Number --enums=String`). Preserve safe Unix milliseconds and
  distinguish missing speed or heading from measured zero.
- **With generation:** pin tools, regenerate in [CI](../.github/workflows/verify.yml),
  fail on drift or breaking changes, type-check both sides and replay shared
  success and error fixtures against each implementation. Keep the
  [feed equivalence](../backend/test/feed.test.ts) and
  [RPC retry and assignment](../backend/test/gps-rpc.test.ts) checks.
