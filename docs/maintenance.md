# Retention and readiness

The `fixes` table holds at most one location per device. Before listening,
Aayo deletes fixes whose **recorded time** is strictly more than 24 hours
old. If that deletion fails, startup exits with an error. At exactly 24 hours
the row survives until a later sweep.

The `traffic` table keeps directed section totals in five-minute buckets.
The sweep removes buckets whose start is more than 14 days old. These
totals hold accumulated metres, elapsed time and sample count. They
contain no device IDs or individual fixes. See [SQLite writes](performance.md#sqlite-writes)
for page sizes, checkpoint thresholds and measured costs.
The [checkpoint comparison](capacity.md#checkpoint-experiment) explains
why large test WALs can improve p99 while leaving long stalls in place.
Public live frames for incremental reads stay in the server's short-lived
[RAM cache](architecture.md#caching-and-drawing).

The same sweep removes expired [suggestion invitations and notes](suggestions.md)
and clears old deletion receipts. The inbox checks its 30-day cutoff on
each read, even before a sweep runs.

Each successful sweep schedules the next one 60 seconds after completion.
On failure the server keeps running, logs one warning and retries every
10 seconds after each failed attempt. A successful retry logs recovery and
restores the normal interval. SIGINT or SIGTERM cancels pending sweeps and
stops the simulator, then drains HTTP requests before closing SQLite.

Allow roughly a minute beyond the cutoff under normal conditions. Downtime,
clock errors, blocked processing or persistent SQLite failures can extend
that window. Keep clocks synchronized. Deleting rows does not securely erase
SQLite pages, the write-ahead log or backups. Protect and expire backups
separately, including copies taken before a restore.

## Monitoring

Probe `GET /healthz` with a timeout. Both responses use `Cache-Control: no-store`.

- **200** `{"status":"ok","mode":"live"}` (or `"demo"` or `"practice"`): startup completed,
  the latest sweep succeeded and the SQLite `settings` row matches the configured mode.
- **503** `{"status":"unavailable"}`: the simulator is still starting,
  cleanup is retrying or stopped, or the
  settings row is missing, unreadable or mismatched. A failed read is checked
  again on the next probe. Successful reads alone cannot clear a failed sweep.

Alert on 503 or timeout. Check the service journal, disk space, SQLite file
and directory permissions, competing writers and the configured database
path and mode. Never change the mode row to force a match. Confirm recovery
with another probe. Monitor telemetry freshness and write failures separately:
the probe does no test writes or full database integrity checks.
