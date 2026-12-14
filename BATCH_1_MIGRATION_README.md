# DairyTrack v0.8.0 — Batch 1 / STEP-049 rehearsal

Status: implementation candidate; migration acceptance pending execution using your installed better-sqlite3 driver and copies of your actual databases. Do not start the app or migrate either original database yet. No dependencies added. No original migration files included or altered.

## Files

- `server/src/db/migrations/003_multi_tenant_schema.sql`: two new tables, tenant-scoped reconstruction of the 17 original application tables, old column preservation assertions, original indexes plus scoped indexes, immutable ownership triggers, high-water marks and session revocation.
- `server/src/db/migrate.js`: existing journal, backup and immediate transaction retained; backup checksum, explicit maintenance approval, exact legacy schema validation, single-business mapping guard, FK re-enable in finally, pre/post business integrity checks.
- `server/src/db/integrity.js`: retain IC-01–19 and add IC-20–25.
- `server/scripts/seed-demo.js`: retain the original A1 fixture, add A2/B1/B2; export fixture functions for isolated tests; retain non-production/nonempty database refusal. The three extra booths have one synthetic territory/customer each, not copies of production data.
- `server/tests/db/integrity.test.js`: removes dependency on configured application database.
- `server/tests/db/tenant-migration.test.js`: four additional tests covering legacy preservation and backup inspection, fresh/multi-tenant scope and historical customer movement, post-copy rollback, ambiguous legacy data rejection.

## Explicit migration decisions

- The supplied development database is a single synthetic business. Map it to `Demo Workspace A` / `Booth 1` for rehearsal. All old IDs and packet values are retained. Sessions are intentionally revoked.
- The default empty database must not receive a fabricated business. Only the exact five original, unowned, unreferenced catalogue seed entries may be discarded during migration of an otherwise empty database; future workspace provisioning creates each owner's catalogue. Keep AUTOINCREMENT high-water marks. A customized unowned catalogue or multiple legacy owners aborts instead of guessing.
- Existing v2 databases require explicit maintenance via the migration CLI; normal application startup cannot silently migrate them. Stop all writers during maintenance. Fresh database creation is supported. Migration 003 must run through the runner, not sqlite3 directly.
- The full backup is an administrator/server-operator operation. Existing CLI scripts remain unchanged; no owner backup HTTP endpoints are introduced. Provisioning and role/session/API authorization follow in the next batch.
- Temporal membership is maintained internally for historical validation, without introducing a transfer screen or combined report. API/service write restrictions, active account guards and query isolation are still pending.

## Install and test

Stop running dev servers with Ctrl+C before continuing. Start from clean `develop`. The ZIP contains paths relative to the repository root. Replace only the six implementation files and add this README. The original 001/002 SQL files stay unchanged. Adjust the ZIP path if your browser downloaded it somewhere else.

```bash
cd ~/milk-reconciliation
unzip -o ~/Downloads/DairyTrack_Batch1.zip -d .
git status --short
cd server
npm test
```

Expected: 12 tests, zero failures, assuming the previous eight remain present. The intentional API error test may print a stack trace; inspect the actual test summary. Do not proceed on any failure.

## Rehearse on database copies only

In a single terminal, from repository root:

```bash
cd ~/milk-reconciliation
REHEARSAL=$(mktemp -d /tmp/dairytrack-rehearsal.XXXXXX)
echo "$REHEARSAL"
sqlite3 -readonly data/milk-dev.db ".backup '$REHEARSAL/milk-dev-copy.db'"
sqlite3 -readonly data/milk.db ".backup '$REHEARSAL/milk-empty-copy.db'"
DB_PATH="$REHEARSAL/milk-dev-copy.db" \
BACKUP_DIR="$REHEARSAL/backups" \
DAIRYTRACK_LEGACY_MIGRATION=1 \
DAIRYTRACK_LEGACY_WORKSPACE='Demo Workspace A' \
DAIRYTRACK_LEGACY_BOOTH='Booth 1' \
node server/src/db/migrate.js
DB_PATH="$REHEARSAL/milk-empty-copy.db" \
BACKUP_DIR="$REHEARSAL/backups" \
node server/src/db/migrate.js
```

If any command fails, stop and report. Copies must exist and be verified before migration; do not substitute original DB_PATH values.

```bash
for db in "$REHEARSAL/milk-dev-copy.db" "$REHEARSAL/milk-empty-copy.db"; do
  echo "===== $db ====="
  sqlite3 -readonly -header -column "$db" "
    SELECT version,name FROM schema_migrations ORDER BY version;
    PRAGMA integrity_check;
    PRAGMA foreign_key_check;
    SELECT 'workspaces' AS entity,COUNT(*) AS n FROM workspaces
    UNION ALL SELECT 'booths',COUNT(*) FROM booths
    UNION ALL SELECT 'users',COUNT(*) FROM users
    UNION ALL SELECT 'customers',COUNT(*) FROM customers
    UNION ALL SELECT 'rounds',COUNT(*) FROM daily_rounds
    UNION ALL SELECT 'presets',COUNT(*) FROM return_product_presets
    UNION ALL SELECT 'sessions',COUNT(*) FROM sessions;"
  DB_PATH="$db" node server/scripts/check-integrity.js
done
```

Expected development copy: 1 workspace, 1 booth, 4 users, 17 customers, 92 rounds, 5 presets, 0 sessions. Expected empty copy: all these counts 0. Both journal versions 1/2/3, SQLite integrity `ok`, no FK violation rows, 25 business/engine checks passing. Retain rehearsal backups and share test/inspection output (no personal data). Confirm both originals still report migration versions 1/2. Do not commit or migrate originals until rehearsal acceptance.

## Verification already performed in preparation

- Parsed the actual supplied 001/002 SQL and v0.8.0 entity registry; regenerated schema using explicit old-column projections and all declared composite FKs.
- Python SQLite SQL reconstruction smoke tests passed for empty and one-owner synthetic databases.
- Node 22 syntax checks passed. Five database tests passed using a temporary compatibility adapter over Node's built-in SQLite (not better-sqlite3). Adapter is not included in this ZIP and must not be installed into your repository. Actual driver execution and original-database-copy rehearsal remain pending on Fedora. Full API isolation and UI testing are not certified by this package.
