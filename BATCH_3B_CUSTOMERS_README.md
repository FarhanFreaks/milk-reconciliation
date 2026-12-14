# DairyTrack v0.8.0 — Batch 3B: customer management

## Install

This source-only package requires Batch 1, Batch 2 and Batch 3A. Stop the backend, preserve any uncommitted work, and extract at the repository root. Only the central routes/index.js file is replaced; merge its customer import/mount manually if you customized that file. No new dependency, schema migration, account activation or demo seed is required.

```bash
cd ~/milk-reconciliation
unzip -o ~/Downloads/DairyTrack_Batch3B.zip -d .
git status --short
git diff --check
cd server
npm test
```

Expected total: 30 test groups (23 from earlier batches, six new service groups and one new HTTP group), assuming no other tests were added. The six customer groups and all 19 available database/service groups passed in an isolated Node SQLite compatibility rehearsal. This is not the actual better-sqlite3 driver or HTTP runtime. All seven new/updated JS files passed syntax checks; the HTTP test is supplied for local execution. No existing development database was modified during the rehearsal.

## Files and responsibilities

| File | Purpose |
|---|---|
| server/src/repositories/customerRepository.js | Date-effective, workspace-scoped read queries for customers, histories, packet requirements and affected rounds. |
| server/src/services/customerService.js | Validates operations, calculates packet quantities, controls lifecycle and transactions. |
| server/src/services/draftRosterService.js | Loads eligible roster, validates existing absences, synchronizes snapshots and derives totals. Caller must use an active transaction. |
| server/src/routes/customers.js | Owner-only customer HTTP routes with selected-booth authorization. |
| server/src/routes/index.js | Adds customer router mount before 404 handler. |
| server/tests/services/customers.test.js | Six groups using disposable synthetic databases. |
| server/tests/api/customers-api.test.js | One HTTP group verifying role and resource scope and basic customer API operations. |

## API contracts

All paths below start with `/api/booths/:boothId/customers`.

| API | Method | Suffix | Purpose |
|---|---|---|---|
| 016 | GET | (none) | List with territoryId, status, search and date filters. |
| 017 | POST | (none) | Register customer and first packet requirement. |
| 018 | PATCH | /:id | Update name and optional phone only. |
| 019 | POST | /:id/deactivate | Inclusive lastDeliveryDate, explicit confirm. |
| 020 | GET | /:id/quantity-history | Read packet requirement history (legacy split null). |
| 021 | POST | /:id/quantity-history | Append effectiveFrom, full packetItems replacement. |
| 042 | POST | /:id/transfer | toTerritoryId, effectiveFrom, confirm. |
| 043 | POST | /:id/reactivate | reactivationDate, confirm. |
| 044 | GET | /:id/history | Current/scheduled membership and service periods (not full transfer timeline). |

Owner must be authenticated and have completed the initial password change. Source scope is derived by middleware; transfer destination must be active and in the same workspace. Dates are calendar dates in configured business time zone. Never accept client quantityMl, packet names/sizes or scope overrides. Duplicate names and phones remain legal; advisory duplicate review is a frontend requirement and must use status=all in the authorized booth. No automatic merging. Stable CUS reference is derived from id in the UI; search accepts its exact numeric identity.

## Decisions and limitations to verify

- Registration/deactivation cannot invalidate any submitted or reopened round in affected membership intervals. Registration additionally checks all rounds of the chosen territory from its first service date. Deactivation lock failures use DATE_NOT_ALLOWED (409); invalid open service period uses BUSINESS_RULE_VIOLATION / DATE_NOT_ALLOWED. No blanket today-or-later restriction for registration, quantity changes or deactivation. Any affected overdue draft blocks the administrative change rather than being rewritten. These are conservative development guards under OD-009/OD-016; no automatic date shifting.
- A future initial registration returns a business-date view with null applicable membership and quantity. Under current date-applicable booth directory scope it becomes visible on its effective date (or an explicit future date filter); current master-data detail/write access requires current membership. Review future-initial-registration UI handling when implementing UI-05. Scheduled reactivation/transfer cannot be duplicated or cancelled through an unsupported action. Reactivation checks affected locked dates, not just the proposed start date. Inactive customers can retain open requirements.
- Refresh only packet-mode drafts, require verified packet history for every eligible customer, and preserve committed packet selections. If a saved selection is no longer allowed, reject the whole transaction with DRAFT_ABSENCE_CONFLICT. If a still-valid selection becomes full or partial after a requirement change, derive its new classification. Existing invalid extra-sale selections remain recorded with expected/difference unavailable and pending status; explicit sale correction and submission guards will be implemented in the daily-round batch. No automatic clamp. The underlying legacy draft verification workflow is not implemented here.
- Cross-booth transfer refreshes both affected drafts atomically and preserves all historical round rows. The old booth cannot use current customer history/edit endpoints after the effective date; it can read its own dated directory and later reports. A new historical report UI is not introduced. The helper is intended for authorized internal callers only; future round API must enforce its own authorization and date/row-version rules.
- No UI, manual duplicate candidate review, API-005 deliveryman home, daily round write APIs, reporting or historical correction is included. These remain pending. The entire blueprint test registry is not yet verified.

## Next

After local `npm test` passes, commit the customer package on develop. The next batch implements daily round creation, absence selection, aggregate extra sales, actual returns and submission, using the shared roster refresh and the existing authenticated scopes.
