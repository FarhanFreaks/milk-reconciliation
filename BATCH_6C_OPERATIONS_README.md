# DairyTrack — Batch 6C: Daily operations and reports UI

Apply after Batches 1–5 and 6A–6B. The package updates the React client only. It does not alter SQLite, backend routes, dependencies or lockfiles. Preserve local fixes before overwriting the three existing files.

## Install and verify

From the project root:

```bash
cd ~/milk-reconciliation
unzip -o ~/Downloads/DairyTrack_Batch6C.zip -d .
git diff --check
git status --short
cd client
node --test tests/*.mjs
npm run build
```

Expected: 14 frontend utility tests (7 earlier + 7 new). Run the existing server with `DB_PATH=data/milk-dev.db npm run dev` and the existing client with `npm run dev`, in their respective directories, only if not already running. Avoid duplicate server processes on port 3000. No reseeding, password reset or new npm install is necessary.

## Files

| File (relative to client) | Responsibility |
| --- | --- |
| src/features/operations/roundUtils.js | Pure packet selection, aggregation, comparison, report query helpers |
| src/features/operations/RoundFields.jsx | Absence-only customer editor, packet counters, return confirmation, saved review |
| src/features/operations/RoundPage.jsx | Draft preview/create/save, four steps, version-aware writes and explicit submission |
| src/features/operations/CorrectionPage.jsx | Exact historical round read, reopen, correction preview and confirmation |
| src/features/operations/ReportsPages.jsx | Reconciliation and monthly absence report, filters, CSV/print |
| src/styles/operations.css | Shared Arctic Ice operational layout, responsive controls, print table |
| src/App.jsx | Replace placeholder routes with live screens; focused workflow layout |
| src/features/lineman/LinemanPage.jsx | Round entry and historical review links |
| src/index.css | Import operations styles |
| tests/operations.test.mjs | Seven utility test groups |

## Screen and API mapping

- UI-08 / UI-09: `/lineman/round/:territoryId/:date/:step` and `/owner/booths/:boothId/round/:territoryId/:date/:step`, where step is absences, extra-sale, return, or review. API-022–025: GET by date/territory, POST initialize, PUT save, POST submit. Existing catalogue APIs supply active return presets. The server authorizes each request. Draft changes are saved only when Save and continue succeeds. Unmarked customers are fully delivered. The extra-sale pool is packet-specific and an invalid saved extra-sale count remains visible for correction. Actual returns are independent. Explicit zero is confirmed by the checkbox with all counts empty/zero. A mismatch may be submitted. No scalar-volume edit is offered.
- UI-10: `/owner/booths/:boothId/reconciliation`, API-033. Date view includes missing-round coverage; date range lists saved rounds. Owner entry is available for today's assigned territory. Historical round links use the server round ID.
- UI-11: `/owner/booths/:boothId/reconciliation/:roundId/correct`, API-029, API-026–027. Reopen is separate from correction; the editor compares saved and proposed quantities, uses the historical roster, and sends rowVersion plus explicit confirmation. Legacy absence and extra-sale scalar amounts are read-only. Actual return and note corrections follow existing server validation. Cancellation leaves a reopened round reopened.
- UI-12: `/owner/booths/:boothId/report`, API-034–035. Choose reference month OR collection starting month (16th through next month's 15th), territory and optional customer ID. Show full absence day counts, partial milk, customer details and excluded territory-day warnings. CSV is exported by the server for the report filters, not the local name-search view. Print contains the displayed detailed rows. No billing is added.

## Manual verification (use MILKY for new writes)

1. Owner: create or verify an active booth, assigned deliveryman and customers with verified packet requirements. Use the actual current business date for new rounds. Preserve the original December fixture.
2. Sign in as the assigned deliveryman. Start today's round. Full absence, partial absence, clear, and an untouched customer should produce only nonzero absence entries. Verify saved changes after refresh.
3. Save extra sales; exceed the available product count and check the error. Reduce an absence after saving extra sales and verify the saved invalid sale remains visible and blocks submission.
4. Record actual return independently. Test no-return as an explicit zero, and a nonzero mismatch. Review and confirm; submission locks the round. Owner should see it in reconciliation.
5. Owner: reopen a submitted round and verify exclusion from dashboard/report totals. Correct and confirm, then verify inclusion again. Try stale version in separate tabs and reload on conflict. Test read-only historic/legacy data and inactive booth behavior.
6. Open Demo Workspace A, select 6 December 2026 for reconciliation and November 2026 for absence report. If the fixture remains unchanged, expect North Street difference −165 ml, 7 complete absence days, 2 L partial absence, 5 affected customers. Verify CSV and printed report.
7. Check desktop/mobile, both roles, role/booth isolation, error and expired-session states.

## Verification and open work

The combined copied client source was parsed (28 JS/JSX/MJS files, 105 local import/export paths); all 14 utility tests passed in the container. This is not a Vite build, browser test, or actual end-to-end API verification. The existing 44 backend tests were user-confirmed before this client-only batch, not rerun here.

Implementation decisions and limitations: the focused editor removes the global dock/booth selector during editing; navigation is through explicit workflow links. Local unsaved-change confirmation handles link clicks and page unload, but browser history back/forward and in-flight writes during browser navigation still need stronger guards. The return-recheck flag is scoped to the user/round in tab session storage; it survives a refresh in that tab, not other clients or server-side changes. Backend rowVersion and packet validation remain authoritative; cross-client persistent return-recheck semantics need review. Saved totals are authoritative; proposed correction values are local previews. Report customer filtering accepts numeric ID, with local name search; inactive-booth historical territory options and polished filter interactions remain refinement items. No final visual parity or microinteraction acceptance is claimed. Batch 6D must review these issues alongside prototype parity, mobile layout, accessibility, focused headers, and midnight rollover. Scoped integrity API and server startup error handling remain pending backend stabilization. Do not treat the project as production-ready until final verification.
