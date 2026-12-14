# DairyTrack v0.8.0 — Batch 3A: territories, deliverymen, assignments and catalogue

This is a source-only implementation candidate for the existing Batch 2 backend. No database schema changes, new npm dependencies, reseeding, or account creation are required. The current MILKY and Demo Workspace A data are not modified by the test suite.

## Install and verify

From the repository root, stop the server, confirm Batch 2 is committed or otherwise safely saved, then extract this package over the project. Inspect `git status --short`, `git diff --check`, and `git diff`. The one existing file replaced is `server/src/routes/index.js`; preserve any local route changes you made after Batch 2 by merging the new imports and mounts instead of overwriting them.

```bash
cd ~/milk-reconciliation
unzip -o ~/Downloads/DairyTrack_Batch3A.zip -d .
cd server
npm test
```

Expected: 23 test groups (18 from previous batches + 5 new). Four new service groups passed in the container's SQLite compatibility rehearsal. The actual Express HTTP group and real better-sqlite3 driver need your local verification. All new tests create disposable databases; do not supply a development DB_PATH. If anything fails, share the output before committing. Do not include secrets or database files in Git.

## Active contracts

| API | Method / path |
| --- | --- |
| 006–008 | GET, POST `/api/booths/:boothId/territories`; PATCH `/api/booths/:boothId/territories/:id` |
| 009–012 | GET, POST `/api/booths/:boothId/linemen`; PATCH `/api/booths/:boothId/linemen/:id`; POST `/api/booths/:boothId/linemen/:id/reset-password` |
| 013–015 | GET, POST `/api/booths/:boothId/territory-assignments`; PATCH `/api/booths/:boothId/territory-assignments/:id` |
| 030 | Owner GET `/api/workspace/return-presets`; deliveryman GET `/api/return-presets` (active only) |
| 031–032 | POST `/api/workspace/return-presets`; PATCH `/api/workspace/return-presets/:id` |

Owner administration requires a valid session, completed temporary-password change and an active authorized booth. Catalogue operations resolve the workspace from the session. Dates use the configured business time zone. All assignment writes are immediate transactions, using inclusive end dates. Password hashing occurs outside the transaction and owner authorization is checked again before writing. No account or historical business row is deleted.

## Explicit edge decisions for review

- Territory/lineman deactivation closes relevant intervals on today's inclusive date; blocks draft/reopened rounds and refuses future scheduled intervals that cannot safely be closed. No history is silently rewritten. Reassignments/corrections that would leave any existing round without its recorded assignment (including draft/reopened) are rejected, even though API-014 specifically mentions submitted rounds. This is a conservative safeguard until the future round workflow is implemented.
- API-011 accepts `confirm: true` in its PATCH JSON body for ending an assigned deliveryman; the specification requires confirmation but does not explicitly place the flag in its body schema. The existing open assignment is closed, sessions revoked, account retained. An inactive territory or account cannot receive a new assignment. Username format matches Batch 2: ASCII letters, digits, dots, underscores, hyphens, first character alphanumeric.
- Catalogue dependencies include every open/current/future quantity-history interval across the workspace, even for currently inactive customers; this matches the existing IC-19 interpretation. Referenced name/size is immutable. Retirement is irreversible; inactive nonretired presets can be reactivated.
- Case-insensitive uniqueness follows the existing SQLite NOCASE collation (ASCII case folding). No new Unicode collation is introduced.

## Not in this package

Customer CRUD and lifecycle (API-016–021, 042–044), draft roster recalculation and packet requirement handling are Batch 3B, not stubs in this package. API-005 deliveryman home/round-state lookup is deferred until the round access policy and historical round presentation are implemented; no claim of full STEP-015 end-to-end acceptance yet. Owner administration UI, all daily delivery operations, reports and production deployment remain pending. The existing tests are not evidence of full 327-case blueprint acceptance. No application code is changed on your machine until you extract the ZIP.

## Test scope

Four service test groups exercise scope, duplicate names, exact historical round preservation, date overlap rollback, account reset/deactivation, session invalidation, and catalogue dependency/retirement rules. One HTTP group tests actual router mounts, cookie/role/scope enforcement, unsafe-origin denial, foreign IDs, scope override rejection, catalogue visibility and forced password guard. Keep both groups self-contained and independent of real development accounts.

After all tests and local review succeed, stage only the eight source/test files and this README. Commit to develop, not main. Batch 2's full local acceptance is still required if it was not previously verified.
