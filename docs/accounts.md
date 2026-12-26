# Accounts and sessions

Anyone can view the transit network and live vehicles without signing in. An
optional account saves preferences across devices. A rider needs only a username
and password. There is no email address or password recovery flow.

## Sign-in and roles

Both roles use `POST /api/session` with JSON `{ "username": …, "password": … }`.
Usernames are case-insensitive and retain their original spelling. Registration
accepts 3–32 ASCII letters, digits, underscores or hyphens, starting with a
letter or digit. Rider passwords must be 12–128 characters.

`admin` is reserved. Set `ADMIN_PASSWORD` to a unique 16–256 character secret
for live operation. Change it by restarting the service with the new value.
Only an explicit loopback demo without `ADMIN_PASSWORD` accepts `admin` with
an empty password (`demoLogin: true`). Keep that demo private to the local
machine. Every `/api/admin/*` endpoint requires the operator: anonymous
requests receive 401 and signed-in riders receive 403.

## HTTP API

Send JSON bodies with `Content-Type: application/json`. All account and admin
writes require the configured `APP_ORIGIN` in the `Origin` header. Local HTTP
development also accepts `localhost` for a configured `127.0.0.1` origin on
the same port.

| Request | Body | Result |
| --- | --- | --- |
| `GET /api/session` | — | Current session, including when anonymous |
| `POST /api/register` | `username`, `password`, optional `language` (`en` or `ne`) | Creates a rider, signs in and returns the session |
| `POST /api/session` | `username`, `password` | Signs in and returns the session |
| `DELETE /api/session` | — | Revokes this cookie and returns the anonymous session |
| `PUT /api/preferences` | Full preferences object | Stores and returns normalized preferences for either role |
| `PUT /api/password` | `currentPassword`, `newPassword` | Rider only. Revokes all sessions for the rider and issues a fresh session |
| `DELETE /api/account` | `password` | Rider only. Removes the account, preferences and sessions and returns the anonymous session |

Sessions contain `authenticated`, `demoLogin` and `user`. The user is `null`
when anonymous; otherwise it contains `username`, `role` (`user` or `admin`),
`preferenceRevision` and `preferences`. The app uses the language shown
at sign-up for the new account. Signing in to an existing account restores
its own language. If a client omits `language` at registration, the initial
preferences are:

```json
{"saved":[],"recent":[],"language":"en","homeStop":null,"mode":"all"}
```

In either language, guest bookmarks stay on this browser. To add them to
the signed-in account, choose **Saved → Copy to my account**. The browser
keeps its own copy when you sign out.

If you opened sign-in or account settings from a trip, **Back to trip**
returns to your walking directions, even if you lost connectivity while
the form was open. Signing in or creating an account starts a new page:
the selected stops and vehicle can return, but you must place the pins
again. A shared trip link never contains their coordinates.

The public guides at `/ne` and `/about` suggest a language for visitors
opening the app. A guest with no saved language keeps that choice in the
current tab across page loads when session storage is available. If storage
is blocked, internal links to fares, downloads and the route update form
preserve the current language in memory. An explicit browser choice takes
priority, and a signed-in rider uses the account language. Following a guide
link does not write to the account.

### Saving preferences

If a signed-in rider loses connectivity, the map keeps the loaded bookmarks
and recent stops available to read. Searching offline does not add to
account history. An open sign-in form or account screen waits for a
connection before allowing changes or sign-out. You can still cancel a
confirmation. Nothing is submitted automatically on reconnection.

After a fresh offline start, the map can use guest bookmarks and
[trips on this device](offline.md). New bookmarks stay on the device.
If the account has not loaded or a signed-in rider goes offline, changing
the language affects the current tab until another switch or a reload.
Even if the first session response arrives later, the reader keeps that
choice. The change is never queued for upload.

Send `user.preferenceRevision` in **`X-Aayo-Preference-Revision`** on every
`PUT /api/preferences`. Missing revisions return **400**. The optional
`X-Aayo-User` header checks the username shown in the tab, ignoring case.
On success the body contains normalized preferences. Keep the revision from
the response's `X-Aayo-Preference-Revision` header for the next edit.

The service compares the revision and writes in one SQLite transaction.
Revisions represent the account and its current preferences. A **409** leaves
the stored settings unchanged:

- If the response includes `current`, it contains the latest account. Reapply
  the intended changes to `current.preferences` with `current.preferenceRevision`.
  The app retries once, preserving unrelated edits and merging bookmark
  additions and removals. A conflicting home stop or mode prompts a review.
- If `current` is absent, refresh the session and confirm the account before
  editing again.

`saved` accepts up to 128 keys such as `line:B1` or `stop:ratna-park`.
`recent` accepts up to eight stop IDs. The server checks the current network,
rejects unknown IDs and removes duplicates in first-seen order. `homeStop` is
a stop ID or `null`. Languages are `en` and `ne`; modes are `all`, `bus`,
`micro`, `tempo` and `minibus`. Only available modes and `all` are accepted.
Invalid fields return 422. When reading stored preferences, the service skips
retired stops and lines, resets a retired home stop to `null` and falls back
to `all` for a retired mode. The next successful save persists the cleanup.
Guest bookmarks use the same 128-item limit in browser storage. Older lists
over the limit can still be reduced.

## Storage and deployment

Back up the database before upgrading. On first open, SQLite migrates
transactionally through v2 (accounts), v3 (fleet revisions), v4 (route shape
versions), v5 (registered vehicle types) and v6 (private suggestions),
retaining fleet data and the demo/live mode. Preference revisions are
computed on demand.
The database holds usernames, preferences and salted Argon2id rider password
hashes. The operator row stores preferences only; the service hashes the
operator password in memory at startup. Restrict access to database files and
backups: home and recent stops can reveal travel habits. Keep request bodies
and cookies out of proxy logs.

An invited driver or fleet office can open **Account → Suggestion inbox**.
This uses the same sign-in as a rider and grants no operator privileges.
The operator account cannot accept invitations. Deleting a recipient
account closes its inboxes and removes the notes it received. Signing out
keeps the browser's local reading keys for the next sign-in. See
[private suggestions](suggestions.md) before clearing site data or moving devices.

**Nearest stop** requests one fresh reading each time you tap it and
calculates straight-line distances in the browser. With no destination set,
a stop within 500 m opens automatically if the reported accuracy is 250 m
or better. Tap the distance on the board to compare alternatives using the
same reading. Asking again clears the previous position, even if the new
request fails. With a destination, a more distant stop or an uncertain position,
the rider chooses from stops within 5 km. Check the walking route, especially
near rivers and steep hills. Selecting a stop in the planner checks
[mapped walking paths](geography.md#walking-paths) on the device.
Reloading clears the location. Coordinates and accuracy are excluded from
account preferences and recent searches. The host can still infer the
area in view from requests for [street and walking tiles](geography.md#downloads-and-browser-delivery).
The browser omits cookies and referrers on those requests. Opening a shared
link can also send stop or route IDs in the page URL. The [example proxy](../deploy/Caddyfile)
omits request details from access logs.

Run one service process per database. Sessions are held in process memory,
expire after eight hours and end on restart. At 4,096 active sessions the
oldest is evicted to make room. The host-only cookie uses `HttpOnly`,
`SameSite=Strict` and `Path=/`; HTTPS enables `Secure` and the `__Host-`
prefix. Use HTTPS outside loopback.

The service allows two concurrent password operations and up to 60 attempts
per minute across the process, including up to 12 per username. Registration,
sign-in, password changes and account deletion share these limits. A 429
response means the client should wait before retrying.
