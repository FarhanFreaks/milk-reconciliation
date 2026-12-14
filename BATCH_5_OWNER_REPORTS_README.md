# DairyTrack v0.8.0 — Batch 5: Owner operations and reports

Prerequisite: Batches 1–4 installed and verified. This package has no new dependencies or schema migrations. Stop the running server before replacing files. Keep existing databases and workspace accounts; no reseeding is necessary.

## Install and test

From the repository root:

```bash
unzip -o ~/Downloads/DairyTrack_Batch5.zip -d .
git diff --check
git status --short
cd server
npm test
```

Expected count: 44 tests (37 from Batches 1–4 + six new service/date tests + one HTTP integration test). If Batch 4 was not yet verified, this test run covers it too. Do not commit failed tests. Use `git diff` and `git status --short` before staging; never commit database files, temporary backups or passwords.

## File responsibilities

- `src/utils/reportDates.js`: calendar month and inclusive 16th–15th collection mapping.
- `src/repositories/ownerReportRepository.js`: read-only scoped SQL for territory coverage, assignments, historical rounds and absence detail.
- `src/services/ownerReportService.js`: coverage, reconciliation filters, submitted-only dashboard totals, monthly grouping and CSV.
- `src/services/ownerCorrectionService.js`: transactional owner reopen and correction using original round snapshots.
- `src/services/dailyRoundService.js`: enable owner review permissions when applicable.
- `src/services/roundPacketService.js`: allow eligible historical return presets during correction, never new-round selection of retired presets.
- `src/routes/ownerReports.js`: dashboard, reconciliation and reports.
- `src/routes/dailyRounds.js`: owner-only reopen and correction routes.
- `src/routes/index.js`: register new owner report routes.
- `tests/services/owner-reports.test.js`: six new service/date test groups.
- `tests/api/owner-reports-api.test.js`: HTTP integration test.

All source and test paths above are under `server/`.

## API contracts

All endpoints require authenticated owner, completed initial password change, and server-authorized booth. Base path `/api/booths/:boothId`.

| ID | Method | Relative path | Input |
| --- | --- | --- | --- |
| API-026 | POST | `/daily-rounds/:id/reopen` | `{rowVersion,confirm:true}` |
| API-027 | POST | `/daily-rounds/:id/owner-correction` | `{rowVersion,confirm:true,entries?,extraSaleItems?,extraSalesNote?,returnItems?,returnEntered?}` |
| API-033 | GET | `/reconciliation` | `date` or `from`+`to`, optional `territoryId`, `status` |
| API-034 | GET | `/reports/absences` | exactly one of `collectionStart` (16th) / `referenceMonth` (YYYY-MM), optional `territoryId`, `customerId` |
| API-035 | GET | `/reports/absences/export` | same as API-034 |
| API-036 | GET | `/dashboard` | optional `date`, `referenceMonth`, `territoryId` |

Owner correction only operates on reopened rounds and requires explicit confirmation and matching rowVersion. Reopening increments version and excludes the round from submitted totals. Correction preserves original responsible deliveryman, submitted actor and original submission timestamp; records reopened/corrected actor and time separately. Packet corrections use the original roster and original required packet counts, including customers who moved later. Historical return selection permits active presets plus retired presets that occur in the round's saved roster or existing return lines. Legacy round changes to absences or extra-sale quantities are rejected; confirm unchanged or valid note/return correction remains possible. No raw ml write bypass. If validation fails, no partial update is committed. Inactive booths permit historical reads only.

Reports include only submitted rounds, including genuine mismatches. Full-day counts and partial absence ml are distinct; full/total ml are derived from authoritative details (CSV includes both). Report checks parent absence totals against detail. Formula-like customer names are escaped for spreadsheet safety. CSV includes only the selected report rows; the JSON report contains coverage warnings. No billing is calculated.

## Date and coverage decisions

- Collection starts on the 16th and ends on the following 15th, both inclusive. Reference month is the complete calendar month before the collection start month. The dashboard default uses the collection period containing the selected daily date, not simply the previous calendar month.
- `2026-12-06` defaults to October 2026; explicitly select November to reproduce the November fixture. `2026-12-16` collection start maps to November 1–30, 2026. February leap years are handled.
- Single-date reconciliation includes missing territories; a date range (max 93 days inclusive) lists saved rounds only. Future daily dates and future reference months are rejected. Current reference month coverage is capped at the current business date; future dates are not labelled missing.
- Historical missing coverage is based on dated assignment evidence or saved rounds, because the current schema does not store effective-dated territory activation history. Today's active but unassigned territories show an unassigned issue (not counted as assigned missing). Historical names reflect current display names because name snapshots are not stored; historical territory identity is preserved. Coverage warnings are booth/territory-level even when a customer filter is applied.
- Missing allocation may be shown as a verified preview, excluded from submitted totals. When no submitted rounds exist, submitted volume totals are null rather than falsely reporting zero. Missing, draft and reopened records are never interpreted as zero absence. Dashboard `activeTerritories` is the date-evidenced coverage row count; historical saved/assigned territories remain visible even if currently inactive.
- Dashboard monthly payload uses API-034's calculation. Frontend partial-failure recovery, warning details, and collection labels require the independent report call. Report CSV is optional scope in v0.8.0 and is implemented here; no print UI yet.

## Fixture expectations

December 6 in Demo Workspace A / Booth 1: 2/3 submitted; allocated 14,825 ml; undelivered 2,825 ml; extra sale 1,000 ml; expected 1,825 ml; actual 1,660 ml; difference -165 ml. Missing Temple Lane allocation preview: 4,000 ml, excluded from submitted allocation.

November 2026 explicit reference: 7 complete customer-days; 7,000 ml full absences; 2,000 ml partial absences; 9,000 ml total; 5 affected customers. No automatic financial deduction.

## Verification and remaining work

All six new service/date test groups and 31 combined database/service tests passed in a temporary Node built-in SQLite compatibility rehearsal. JavaScript syntax checks passed. The adapter is not shipped. Actual Express HTTP and better-sqlite3 tests require the local Fedora environment. Batch 4 local acceptance has not yet been reported. The full 327-case specification registry is not automatically satisfied by these tests.

API-038 booth-scoped integrity HTTP endpoint is deliberately deferred to maintenance/security completion; the existing global CLI integrity checker is not exposed through an owner route. No new global backup or restore HTTP route. Frontend, independent partial-error states, print layout, and manual browser verification remain pending.
