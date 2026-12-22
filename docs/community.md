# Route contributions · मार्गसम्बन्धी सुझाव

Open **Suggest a route update** (`/contribute`) in Aayo. No account or location permission is required. Choose one topic and enter what you know in English or Nepali. Examples below are illustrative.

| Topic | Required | Optional |
| --- | --- | --- |
| Missing route | Start and end stops | Intermediate stops in order; sign, name or route number |
| Stop or bay | Stop or area name; where to board, including direction or landmark | Route |
| Route change | Route and what changed | — |
| Frequency | Route and minutes between vehicles (whole number, 1–360) | Days or time of day |

For example, for frequency, enter a route, **15** or **१५**, and **weekday mornings**. Use endpoints if you don't know a route number. A receipt confirms delivery; operators check suggestions before any map change. If confirmation fails, check the connection and retry the same form. Repeats are combined.

**व्यक्तिगत विवरण नलेख्नुहोस्।** `/contribute` मा साइन इन नगरी सुझाव दिन सकिन्छ। छुटेको मार्गका लागि सुरु र अन्तिम बिसौनी, चढ्ने ठाउँका लागि बिसौनी र दिशा वा नजिकको चिनारी लेख्नुहोस्। मार्ग परिवर्तन भए के फेरियो बताउनुहोस्। सवारी कति बेरमा आउँछ भन्ने थाहा भए मार्ग र मिनेट लेख्नुहोस्। सञ्चालकले सुझाव जाँच्नुहुन्छ। नक्सा आफैँ परिवर्तन हुँदैन।

## Who can read it?

The form sends plain text to the service without account cookies. The application stores the proposal and moderation metadata in SQLite. It doesn't associate them with a rider account, IP address or device. Only the operator role can retrieve contributions through the app. People with database, backup or export access can also read them. Keep names, phone numbers, other personal details and driver feedback out of these reports. [Private vehicle suggestions](suggestions.md) have a separate delivery path. Use synthetic examples in the local demo: anyone with demo operator access can review them.

## Operator workflow

1. Sign in as an operator and open **Route contributions** (`/contributions`). **Pending** lists the oldest first, 20 at a time. Confirm the route, service pattern and direction with the operator. Check actual signs and authorised boarding locations. Dismiss spam, personal data and reports you cannot verify.
2. **Mark reviewed** includes the proposal in **Reviewed → Export all reviewed (JSON)**. This exports all reviewed pages. **Dismiss** removes the text from the queue and subsequent exports, including after review. A stale decision refreshes the list. A downloaded file or backup will still contain earlier data; restrict access and delete copies when no longer needed.
3. Read the export as untrusted input. A reviewed item is a lead for a manual [operator catalogue update](network.md#supply-an-operator-catalogue). Verify both language versions, stop IDs, geometry, bays, service times and fares independently. Run the catalogue checks before deployment. Neither review nor export changes the live catalogue, departure estimates or fleet.

Example export (version 1; timestamps are Unix milliseconds):

```json
{
  "version": 1,
  "exportedAt": 1797898200000,
  "reviewed": [{
    "id": 42,
    "submittedAt": 1797897600000,
    "decidedAt": 1797897900000,
    "proposal": {"kind": "frequency", "route": "B1", "intervalMinutes": 15, "period": "Weekday mornings"}
  }]
}
```

## API and limits

- `POST /api/contributions`: same-origin JSON. Required fields by `kind`: `route` → `from`, `to` (optional `via`, `route`); `stop` → `stop`, `location` (optional `route`); `change` → `route`, `change`; `frequency` → `route`, numeric `intervalMinutes` (optional `period`). Omit empty optional fields. `via`, `location` and `change` allow 240 UTF-16 units each; other text fields allow 80. Unexpected fields and invalid values return 422. The server caps request bodies at 8 KiB.
- Success and duplicates return the same 202 receipt. Case, whitespace and Unicode normalization differences are ignored. No public lookup or status feed exists.
- `GET /api/admin/contributions?status=pending` or `status=reviewed` returns `items` and a `next` cursor. Pass `after=<next>` for the next page. `POST /api/admin/contributions/:id` accepts `{"expected":"pending","action":"review"}` or `action: "dismiss"` with the displayed `expected` status. A conflicting decision returns 409. `GET /api/admin/contributions/export` downloads `aayo-reviewed.json`. These endpoints require an operator session. Writes require an allowed origin.
- Each process accepts at most 60 submission attempts per rolling minute. The database permits 20 new reports per minute, 200 per 24 hours and 2,000 rows total. Limits return 429. These shared limits protect storage; use additional edge rate limiting for a public deployment and keep request bodies out of logs.
- Pending entries expire after 90 days. Reviewed entries expire 30 days after review. Dismissal clears the proposal immediately and leaves its fingerprint and metadata for one day to handle retries. Expired rows are pruned on the next contribution operation; an idle database or an older backup can retain them longer.
