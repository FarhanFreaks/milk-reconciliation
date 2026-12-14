# DairyTrack v0.8.0 — Batch 6B: Owner management screens

## Installation

Requires Batches 1–6A. Save/commit existing frontend changes first. Extract at the repository root. This package replaces only `client/src/App.jsx` and `client/src/index.css`; merge those files if locally customized. No new packages or database changes.

```bash
cd ~/milk-reconciliation
unzip -o ~/Downloads/DairyTrack_Batch6B.zip -d .
git diff --check
git status --short
cd client
node --test tests/*.mjs
npm run build
```

Expected seven frontend utility test groups (three previous plus four new). Restart the frontend if needed. Keep the backend running with the existing `DB_PATH=data/milk-dev.db` configuration. No reseed. The 44 backend tests are unchanged.

## Files

| File under client/src | Responsibility |
|---|---|
| features/management/ManagementUI.jsx | Shared editor, modal confirmation, directory, packet controls, resource states |
| features/management/managementUtils.js | Stable references, advisory candidate matching, packet request validation |
| features/management/PeoplePages.jsx | Territory and deliveryman directory, account and assignment actions |
| features/management/CustomerPages.jsx | Customer directory, creation, history, quantity, transfer and service lifecycle |
| features/management/CataloguePage.jsx | Workspace catalogue and initial Settings navigation |
| styles/management.css | Shared Arctic Ice management styles and responsive layouts |
| App.jsx | Route integration, booth guards, customer detail route |
| index.css | Shared stylesheet import |

`client/tests/management.test.mjs` adds four pure utility tests.

## Routes and backend contracts

- UI-03 `/owner/booths/:boothId/territories`: API-006–008.
- UI-04 `/owner/booths/:boothId/linemen`: API-009–015.
- UI-05 `/owner/booths/:boothId/customers`: API-016–019, 042–043 via detail actions.
- UI-06 `/owner/booths/:boothId/customers/:id/quantity`: API-020–021 and 044, current/scheduled membership and service periods; no independent transfer timeline.
- UI-13 `/owner/workspace/catalogue`: API-030–032. `/owner/booths/:boothId/settings`: links to catalogue, account and booths; integrity explicitly pending.

All writes use existing scoped routes and request fields. No local credentials, synthetic business records, client-supplied workspace IDs, or hard-delete actions. The packet editor sends preset IDs and integer counts. Catalogue dependency and date conflicts remain enforced by server. A duplicate review is advisory; no merging or database uniqueness constraints. Review queries all statuses for the proposed effective date in the selected booth and compares normalized names or phone numbers. A future registration is displayed in a dated directory, while current detail actions require current membership. Cross-booth transfer queries active authorized booths and their active territories; an immediate transfer navigates to the destination detail. Past reports remain scoped to the original booth. Inactive booth master data is unavailable according to the actual backend scope guard.

## Local functional smoke test

Prefer the independent synthetic MILKY workspace rather than changing the original A1 fixture. Use an owner account that has completed password change.

1. Create a booth if needed. Add, rename and inspect a territory. Verify duplicate name errors.
2. Add a deliveryman with a temporary password. Assign an active territory, view assignment history, and check conflict errors when dates overlap. Test password reset with a disposable account only.
3. Create a customer with packet requirements; search by name and CUS reference. Repeat name/phone to verify the advisory without merging. Change quantity on a permitted later date; verify saved history. For a legacy quantity, verify composition is shown as unavailable rather than fabricated.
4. Create another booth and territory in MILKY. Transfer a disposable customer on an allowed date. Verify destination scope and retained reference. Verify service history and a permissible deactivation/reactivation.
5. Add a test catalogue preset; edit an unreferenced preset, check referenced dependency errors, then retire an unused preset. Do not retire original fixtures.
6. Sign in as the other owner and confirm no MILKY customer/territory/catalogue data appears. Verify mobile directory cards and filter sheet. Check build and browser console errors.

## Verification and limits

The four new utility tests and all seven combined utility tests passed in a temporary frontend overlay. JS/JSX parsing, CSS parsing and relative import path existence were checked. This is not a real Vite build, rendered browser, HTTP flow, or acceptance of the full blueprint test registry. React/Vite dependencies are not installed in the rehearsal container. Run local build and live smoke tests before accepting the batch.

This is the functional implementation, not the final Stitch visual polish. Contextual action menus, all motion and focus details, sort/filter parity and all target viewport/appearance combinations are deferred to Batch 6D. Server does not expose a password-change-required flag on deliveryman list or a dependency metadata flag on catalogue list; the interface does not invent them. Current/scheduled membership is shown instead of the obsolete prototype's territory-history timeline. Settings integrity API-038, CLI maintenance completion and UI-08–12 remain pending. Account security already exists in Batch 6A. No backup or restore UI. No automated midnight refresh introduced. No local repository or database has been changed by creating this package.
