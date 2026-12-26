# Private suggestions

A passenger can thank a crew, ask for clearer stop announcements or mention
a loose seat. The driver can read the note when parked. There are no public
reviews, reactions, ratings, rankings or notifications to distract a driver.
This is an asynchronous suggestion box. Use local emergency services for
urgent help.

## Set up one recipient

1. The driver or designated office representative opens `/inbox` and signs
   in or creates a regular account. Use a dedicated browser profile on a
   trusted, screen-locked device. Share **only the username** with the operator.
2. The operator verifies the recipient in person or through an established
   business contact. In **Vehicles**, find the correct vehicle and select
   **Suggestions**. Choose **Driver** for a privately operated vehicle, or
   **Fleet office** for an authorized company inbox. Enter the public company
   name only with its permission. Verify the username and vehicle before
   sending the invitation. No real company is enrolled by default.
3. The recipient opens **Account → Suggestion inbox → Refresh**, checks the
   vehicle, route and role, then selects **Accept on this device** within 48
   hours. Decline a mistaken invitation. An office can accept invitations
   for multiple vehicles in one account. Each vehicle has one recipient.
4. The operator opens **Suggestions → Passenger form** to check the destination.
   On the public HTTPS installation, use **Print vehicle sign**. Scan the
   sign with a separate phone, verify the site and vehicle, then post it
   inside that vehicle. The QR contains only the public form URL. Inspect
   signs regularly for damage or replacement. A loopback demo shows a
   preview because a phone cannot reach the PC at its own `127.0.0.1`.

In the demo, use two separate browser profiles and test messages only.
Simulated vehicle links clear when the server recreates the fleet at
startup. The portable Windows demo discards its whole database on exit.

## Send and read

Scan the sign or open **Leave a private suggestion** on an enrolled vehicle's
map card. A printed link works even when GPS is offline. Check the vehicle
ID, route and recipient before sending. Write a short note in English or Nepali
(up to 500 UTF-16 units). Avoid identifying details. Aayo sends neither the
passenger account nor phone coordinates with a note. Anyone with the public
link can write; there is no proof the writer rode the vehicle.

From a vehicle card, use **Back** to cancel or **Back to vehicle** after
sending. In the same tab, Aayo returns to the departure you selected.
The next stop and estimates update with the latest GPS report. At a change
you can still choose **Rides from here**. A copied link or QR code opens
the public form for that vehicle without a trip attached.

If you see **Checking GPS…**, wait for the update. A bus may have changed
course or stopped reporting while you wrote. Choose **Other departures**
when offered beside a warning. Check for **Board at** beside
your stop before choosing another vehicle. If updates are paused, confirm
service at the stop.

You can use **Back** even while the form is downloading or Aayo is checking
the recipient. If loading fails, choose **Back to vehicle** to keep following
the ride, or **Try again** when you have a connection. Retrying the form
download preserves the walking directions for this trip. Leaving the form
discards an unsent draft.

If connectivity drops, **Retry delivery** reuses the same sealed message
until you edit it or leave the page. There is no background queue. A
confirmation means the service stored the note. It does not promise that
the recipient has read it. The form refuses a changed vehicle or recipient.

While parked, the recipient signs in on the enrolled browser and selects
**Read suggestions**. Use **Hide notes** before leaving the screen. Aayo
hides the notes after two minutes or when the page becomes hidden. The
inbox shows the vehicle, route and Nepal calendar date of receipt. Delete
an unwanted note or disconnect the vehicle to stop new submissions.

## Change of driver, company or device

Use **Disconnect vehicle** in the inbox, or **Suggestions → Disconnect** in
the fleet dashboard, whenever responsibility changes. Remove the old sign.
The recipient is the designated contact for the vehicle, independent of
the GPS sender or who is presently at the wheel. Aayo cannot infer a shift
change. Invite the new recipient and print a new sign after acceptance.
Old links and open drafts cannot deliver to the replacement. Earlier notes
stay with their original recipient until deleted or expired.

**Losing the browser profile, private browsing session, origin or site data
can permanently lose access to past notes.** Signing in elsewhere recovers
the account, while the reading key stays on the original browser. A server
backup cannot replace this key. Disconnect and enroll the new browser for
future suggestions. On a lost device, change the account password from a
trusted browser to revoke sessions, disconnect the vehicle and use the
device's own lock or wipe controls. Signing out leaves local keys in place.

## What is private

```mermaid
sequenceDiagram
  participant O as Fleet operator
  participant A as Aayo
  participant D as Recipient browser
  participant P as Passenger browser
  O->>A: Invite one account for one vehicle
  D->>D: Accept and save a non-exportable private key
  D->>A: Register the public key
  P->>A: Check the current box for this vehicle
  A-->>P: Vehicle, recipient label, public key
  P->>P: Encrypt a fixed-size text field
  P->>A: Sealed note with routing IDs
  A->>A: Check active box, route, limits and duplicate ID
  A-->>P: Accepted
  D->>A: Request own notes while parked
  A-->>D: Encrypted notes
  D->>D: Open locally and display as plain text
```

The browser uses [jose](https://github.com/panva/jose) and Web Crypto to
produce [compact JWE](https://www.rfc-editor.org/rfc/rfc7516) with
`RSA-OAEP-256` (3072-bit recipient key) and `A256GCM`. The protected header
binds the box, vehicle, route and random message ID. The browser stores
the non-exportable key in IndexedDB through
[idb-keyval](https://github.com/jakearchibald/idb-keyval). Message text
does not enter the query cache, browser storage, application logs or the
database. Only the original account can fetch the ciphertext. The fleet
dashboard manages links and shows no note text, counts or passenger identity.

The previous ride stays in the tab's existing history entry. The suggestion
page remembers only which vehicle, route and box opened it. The public link
contains the vehicle and box IDs. Neither the link nor the submitted note
includes the planned stops, departure time or destination unless you write
them in the message. On a shared device, remember that the earlier trip URL
may still be visible in browser history.

This assumes a trusted HTTPS site, operator verification, unmodified client
code and safe devices. The host supplies the JavaScript and public keys. A
malicious deployment, compromised browser or someone with access to the
unlocked recipient device could see future content. The service knows the
recipient account, vehicle, route, submission time and encrypted envelope.
Network operators may observe addresses and timing. The recipient can share
what they read. Do not promise anonymity or independently verified identities.

Notes expire after 30 days. Deleting a note removes its envelope from the
active database and keeps an empty receipt until 24 hours after submission
for retries and abuse limits. Limits are five submissions per box per minute,
100 per box per day and 150 total per minute. Deleting a recipient account
removes the links and its inbox. Follow the [retention](maintenance.md)
and [backup](backup.md) guidance for database files, WAL and older copies.

## Endpoints and tests

Browser writes require the configured `Origin`. Responses use `no-store`.
Inbox requests also send the current `X-Aayo-User`. The server checks the
session independently and refuses a mismatch if another tab changed accounts.
All bodies are JSON; routine deliveries use `202`. See
[the handler](../backend/src/suggestions.ts) and
[shared types](../packages/transit/src/types.ts) for the wire format.

| Path | Access |
| --- | --- |
| `/api/admin/vehicles/:id/suggestions` | Operator: `GET` recipient, `POST` invitation with the quoted vehicle revision in `If-Match`, `DELETE` with the quoted box ID. |
| `/api/inbox/links` and `/api/inbox/links/:id` | Recipient: `GET` own invitations and links, `POST` acceptance with the public key and vehicle, `DELETE` to decline or disconnect. |
| `/api/suggestions/:vehicle` | Public: `GET` active label and public key, `POST` encrypted suggestion without cookies. |
| `/api/inbox/notes` and `/api/inbox/notes/:id` | Recipient: `GET` 20 sealed notes per page (`?before=` with the returned `next` cursor), `DELETE` one note. |

Run `bun test backend/test/suggestions.test.ts`. With both builds and
Playwright browsers installed, use `bun run test:e2e e2e/suggestions.spec.ts`
to exercise the separate operator, passenger, driver and company browsers.
