# DairyTrack v0.8.0 — Batch 4: Daily delivery operations

Prerequisite: Batches 1–3B installed, with 30 local automated tests passing. Stop the backend before extracting. No schema change or additional npm dependency is required.

## Install and verify

From repository root:

```bash
unzip -o ~/Downloads/DairyTrack_Batch4.zip -d .
git diff --check
git status --short
cd server
npm test
```

Expected: 37 tests (30 existing + six service tests + one HTTP integration test). The tests create temporary databases, use synthetic records and remove their files. Do not reseed or activate accounts again. Commit only after verification, and never commit SQLite files or credentials.

## Files

- `server/src/repositories/roundRepository.js`: scoped SQL reads and immutable snapshot retrieval.
- `server/src/services/roundPacketService.js`: packet input validation, absence pool, independent actual returns and child writes.
- `server/src/services/dailyRoundService.js`: scope checks, preview/create/save/submit, versioning and history.
- `server/src/routes/dailyRounds.js`: owner and deliveryman HTTP routes and deliveryman home/history.
- `server/src/routes/index.js`: mount the new routers; retain previous routes.
- `server/tests/services/daily-rounds.test.js`: six independent service tests.
- `server/tests/api/daily-rounds-api.test.js`: one HTTP integration test using authenticated sessions and a separate empty territory.

## API contracts

Owner base `/api/booths/:boothId/daily-rounds`; deliveryman base `/api/daily-rounds`. Session and role required; owner booth explicit, deliveryman booth derived from live account. IDs in body must be integers. GET territory/date uses query values.

| ID | Method | Path relative to base | Request |
| --- | --- | --- | --- |
| API-022 | GET | `/` | `?territoryId=...&date=YYYY-MM-DD` |
| API-023 | POST | `/` | `{territoryId,date}` |
| API-024 | PUT | `/:id` | `{rowVersion,entries?,extraSaleItems?,extraSalesNote?,returnItems?,returnEntered?}` |
| API-025 | POST | `/:id/submit` | `{rowVersion,confirm:true}` |
| API-029 | GET | `/:id` | none |
| API-005 | GET | `/api/lineman/territories` (absolute) | `?date=YYYY-MM-DD` optional |
| API-028 | GET | `/api/lineman/rounds` (absolute) | `?from=...&to=...&territoryId=...` optional |

The preview is read-only and returns `round:null` plus the applicable customer requirements. Allocation preview is derivable from those customers. A new round snapshots all verified requirements using the existing draft-roster service. All write totals are computed server-side; scalar volume overrides are rejected. A draft can be created/saved/submitted only on the business date. Version conflicts return the current round state in `error.details`. Existing invalid extra-sale selections may remain after absences change; the expected value becomes null and submission is blocked. Actual returns are independent, so valid mismatches are accepted.

Example autosave body (IDs illustrative, use IDs from round and catalogue responses):

```json
{
  "rowVersion": 1,
  "entries": [{"customerId": 4, "packetItems": [{"presetId": 1, "quantityCount": 1}]}],
  "extraSaleItems": [],
  "returnItems": [],
  "returnEntered": true
}
```

Omitted sections remain unchanged. Empty entries clears absences; empty sales clears sales; empty returns without explicit `returnEntered:true` means missing entry; `returnEntered:false` without a return array explicitly clears saved returns. A nonempty list with false is rejected. New return selections require active presets; saved valid return snapshots may be retained if omitted. Extra sales use the exact saved absence packet pool, not interchangeable volumes. New legacy drafts are blocked; historical unknown packet composition is represented as null and only known legacy customer rows are shown. No fabricated historical roster.

## Development decisions and remaining work

OD-003: history defaults to 31 days including today, with an explicit maximum 93-day range and 93-day lookback cap for deliverymen (development decision, still owner-reviewable). Owners can read existing historical rounds for their own inactive booths; writes are blocked. Current assignment is required for today's deliveryman operations; historical reads use original responsible deliveryman. Existing draft changes use section replacement, so absence child IDs/timestamps may change on explicit section replacement; submitted records remain unchanged. Permissions for reopening/correcting are temporarily false until API-026/027 are implemented in Batch 5. Session middleware may refresh session last-seen on reads; business round preview never creates a round. No UI, owner reports or corrections in this package.

## Verification

All six new service test groups passed in an isolated rehearsal using Node's built-in SQLite via a temporary better-sqlite3 compatibility adapter. Combined database/service regression: 25 tests passed. Syntax checked all seven JS files. The adapter is not distributed. Actual Express HTTP integration and Fedora better-sqlite3 verification must be performed locally with `npm test`. This does not establish full specification acceptance.
