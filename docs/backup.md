# Back up and restore Aayo

Run from the project root with Bun 1.5.0 as the account that owns the database.
Supply both paths explicitly. Substitute the server's actual `DB_PATH` if
configured. Both commands expect live data by default; append `--demo` to
both for a demo database (`data/demo.sqlite` by default).

## Online backup

```sh
mkdir -m 700 -p backups
bun tools/backup.ts backup data/live.sqlite backups/live-2026-12-20.sqlite
```

The server may keep writing. SQLite's `VACUUM INTO` reads a consistent snapshot,
including committed changes in the write-ahead log (WAL). Copying only the
running server's main file can lose these changes. Allow space for the snapshot
and for WAL growth during the read. SQLite may need access to the source
directory to manage its WAL and shared memory files.

Use a fresh filename each time. Keep encrypted copies off-host and test a
restore before upgrading. The snapshot contains locations, device token hashes,
rider password hashes, preferences, suggestion recipients, routing metadata
and encrypted notes. The private reading keys stay on recipients' devices.
Protect the snapshot like the live database.
Keep the operator password and deployment configuration separately.

## Offline restore

1. Stop the server. Keep the original database and its sidecars together for
   rollback. Choose a new, unused filename in a private directory.
2. Restore from a standalone backup, with no process using either path:

   ```sh
   bun tools/backup.ts restore backups/live-2026-12-20.sqlite data/recovered.sqlite
   ```

3. Check the reported mode and schema version. Set `DB_PATH=data/recovered.sqlite`
   in the service environment and restart in the same mode with the normal
   configuration. Check vehicles, assignments and account access. Sessions
   expire on restart. Review password changes, account deletions and device
   revocations made since the snapshot; the restore rolls them back. **Before
   reopening the proxy**, also check suggestion recipients, invitations and
   deleted notes. A restored box can reactivate an old printed link. Revoke
   obsolete links and repeat any required deletions.

The CLI preserves schemas v1 through v8. The server migrates older versions on first startup.
Snapshots also contain community reports and traffic history. Apply the
same retention policy to backups and recheck dismissed reports after restore.
Start the new server with **the same route catalogue** when upgrading: it
records each existing vehicle's type from its assigned route. Back up before
upgrading. For rollback use a pre-upgrade snapshot with the older server.
Both commands check the staged database's schema against Aayo, mode, SQLite
integrity and foreign keys. Custom schema changes and unknown versions are
rejected. Use trusted backups: these checks cannot authenticate the file or
establish how recent its data is.

## File safety and errors

Use regular files and existing directories on a local filesystem supporting
hard links and Unix permissions. A private temporary directory beside the
destination holds the copy until verification. Publication creates a new
owner-only file (`0600`) without replacing an existing name, including a
dangling symlink. The CLI refuses destination SQLite sidecars and refuses
restore inputs with `-wal`, `-shm` or `-journal` companions. Never delete
sidecars to bypass a check. Take a fresh online backup from the intact database.

Errors go to stderr with a nonzero exit status. Check paths, permissions, free
space and mode before retrying. After an interruption, check for abandoned
`.aayo-*` staging directories containing sensitive data before cleanup.
