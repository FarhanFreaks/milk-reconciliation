# DairyTrack v0.8.0 — Final Functional Verification Report

**Date:** 14 December 2026  
**Scope:** Multi-tenant / multi-booth v0.8.0 functional remediation, security hardening, and independent verification (`Phase 1`–`Phase 5`)  
**Functional Gate Status:** **PASS for v0.8.0 mandatory functional requirements on the verified host**  
**Overall Release Status:** **Not declared production-ready. Visual/accessibility review, target-hardware performance, and supported-device coverage remain outstanding.**

---

## 1. Executive Summary & Readiness Status

This acceptance pass resumed the existing v0.8.0 verification, traced the five priority behaviors through their production paths and reran the regression suites after the fixes. The work adds tenant-safe actor checks, replay protection, optimistic concurrency, server-side return rechecks, backup/restore maintenance, booth-scoped integrity checks, report fixes, safer round autosave and operational recovery. Evidence comes from fresh test runs on disposable databases and headless Chrome.

- Server tests: **59/59 pass**, zero failures or skips.
- Client unit tests: **16/16 pass**.
- Production build: pass. Oxlint reports zero errors and 29 warnings.
- Isolated API, CLI, browser and scale tests: **24/24 pass**, zero failures or skips. Eleven Chrome workflows passed (eight general workflows and three customer workflows within the 24).
- TC-174 synthetic dataset: 50 territories, 600 customers and 54,800 rounds. Dashboard 47.6 ms, monthly report 37.8 ms, reconciliation 9.1 ms on this host. Report query plans use the round index for absence detail.
- The earlier interactive account provisioning test passed in a temporary PTY. Password input remained hidden.

### Priority acceptance results

| Behavior | Final evidence |
|---|---|
| F13, account switch | A stale owner tab tried to save a booth under the new owner’s cookie. The form received an actor mismatch and the database booth count stayed fixed. Authenticated UI writes carry the tab’s expected user ID. The server also checks this header on scoped reads and logout. Legacy API calls may omit it. |
| F14, interrupted registration | Chrome lost a response after the customer committed. An expired session interrupted the retry. After same-owner sign-in, the unchanged form recovered the original result using the same key. Database checks verified one customer, service period, membership, quantity history and packet allocation. Fresh registration with duplicate consent still allowed a distinct customer. |
| F02, return confirmation | A change in expected preset identity at the same volume required another check and preserved physical lines. The other actor’s draft submission and a reopened-round correction that changed the expected packets were rejected until return confirmation. Corrections that only change a note still use the saved return. |
| Idle expiry and recovery | A passive status request before the owner’s eight-hour deadline did not extend it. Chrome reached Retry inside the active modal, retained the pending values, signed the same owner in through another tab and saved once on explicit submission. |
| Monthly absence quantities | Screen and print derive full milk from the submitted historical entries returned by API-034. The November fixture had 7 full days, 7,000 ml full, 2,000 ml partial and 9,000 ml combined. Searching for Lakshmi printed 1,500 ml full and combined. CSV retained the selected booth/month scope. |

**Release assessment:** Functional acceptance passed on this host. Production readiness is still open because the separate UI/UX phase is on hold, target lab hardware and non-Chrome devices were unavailable, and complete accessibility evaluation remains outstanding. No unresolved business decision blocks the verified local workflow.
---

## 2. Summary of Completed Functionality

### 2.1 Security, Authentication, & Tenant Isolation (`server/src/`)
- **F13 Cross-Tab Actor Precondition** (`middleware/session.js`, `services/sessionService.js`): Exported `sessionDigest(token)` (SHA-256 hex digest; never exposes raw session tokens); `loadSession` sets `Cache-Control: no-store`, populates `req.sessionId` and `req.actorKey`, and rejects mismatched `X-DairyTrack-Actor` headers with `409 SESSION_ACTOR_MISMATCH` (`Signed-in account changed in another tab. Refresh before saving.`) before the business handler runs, covering authenticated mutations including `/api/auth/change-password`.
- **F24 & F26 Workspace Layering & Validation Ordering** (`routes/workspace.js`, `services/workspaceService.js`, `repositories/workspaceRepository.js`): Extracted inline SQL and transactions from `routes/workspace.js` into `WorkspaceService` / `WorkspaceRepository`; `WorkspaceService.renameBooth` checks active booth ownership (`404 NOT_FOUND`) before body validation so empty payloads cannot mask foreign `boothId` checks.
- **Input & Guard Hardening** (`utils/authValidation.js`, `services/accessPolicy.js`, `services/authService.js`, `config/index.js`): `positiveId()` accepts only safe positive integers (`number` or canonical `/^[1-9]\d*$/` `string`), rejecting arrays, objects, booleans, `null`, and `undefined`. `AccessPolicy.historicalRound` aligns with `DailyRoundService.authorize` / `AD-006` (`403 FORBIDDEN_TERRITORY` for same-booth wrong-lineman access, `404 NOT_FOUND` outside booth/workspace). `AUTH_THROTTLED` (`429`) surfaces uniform wait guidance (`Too many attempts. Wait up to 5 minutes before trying again.`, `details: { retryAfterSeconds: 300 }`). Removed unused `sessionSecret` from `config/index.js`. Verified composite FKs (`lines 41-393`) and `BEFORE UPDATE` immutability triggers (`lines 528-598`) in `migrations/003_multi_tenant_schema.sql`.

### 2.2 Backend Schema, Integrity, Business Rules, & CLI Runtime (`server/`)
- **Migration `004_functional_completion.sql`** (`server/src/db/migrations/004_functional_completion.sql`): Adds `idempotency_keys` (scoped to `workspace_id, booth_id, user_id, route_key, idempotency_key`), `customers.row_version` (`INTEGER NOT NULL DEFAULT 1`), and `daily_rounds.return_recheck_required` (`INTEGER NOT NULL DEFAULT 0`).
- **F05 (`API-038`) Booth-Scoped Integrity** (`server/src/db/integrity.js`, `services/ownerReportService.js`, `routes/ownerReports.js`): Added `runBoothIntegrityChecks(db, scope, { today })` and mounted `GET /api/booths/:boothId/integrity` with `requireOwnerBooth({ historical: true })`. Omits system-only `IC-11` / `IC-20` and scopes every check and sample to the requested booth (plus shared workspace catalogue checks without exposing foreign IDs/counts).
- **F02 & F26 Server-Side Return Recheck & PUT Guard** (`services/dailyRoundService.js`, `services/draftRosterService.js`, `services/ownerCorrectionService.js`): Preserves `return_entered = 1` and `daily_return_items` (`IC-02` compliant) while setting `return_recheck_required = 1` whenever expected return composition changes without `returnItems` or `returnEntered: true` in the `PUT` (and in `draftRosterService.updateRoundTotals`). Exposes `returnRecheckRequired` on round DTOs, emits `RETURN_RECHECK_REQUIRED` in `issues` (`canSubmit: false`), blocks `submit()` (`422 BUSINESS_RULE_VIOLATION`), clears `return_recheck_required = 0` on return confirmation or `OwnerCorrectionService.correct()`, and rejects version-only `{ rowVersion }` `PUT` calls (`400 VALIDATION_ERROR`).
- **F14, F15, & F25 Customer Idempotency, Concurrency, & Query Batching** (`routes/customers.js`, `services/customerService.js`, `repositories/customerRepository.js`, `repositories/roundRepository.js`): `POST /booths/:boothId/customers` honors `Idempotency-Key` (`201` replay on matching payload hash; `409 CONFLICT_DUPLICATE` on mismatch). Customer DTOs expose `rowVersion`; `PATCH /booths/:boothId/customers/:id` checks a supplied `rowVersion` (`409 VERSION_CONFLICT`). Batched N+1 queries (`CustomerRepository.directory`, `packetsByHistory`, `RoundRepository.allRegularPackets`, `allAbsencePackets`).
- **F17, F06, F08, F09, & F19 Operations & Reporting** (`routes/masterData.js`, `services/masterDataService.js`, `services/ownerReportService.js`, `routes/ownerReports.js`):
  - **F17**: `updateTerritory` and `updateLineman` allow deactivation when only past overdue drafts (`status = 'draft' AND delivery_date < today`) exist, while still blocking on `status = 'reopened'` for all dates and today's drafts; `updateLineman({ active: false })` revokes sessions immediately.
  - **F06**: `GET /booths/:boothId/territories` permits `requireOwnerBooth({ historical: true })` (keeping `POST`/`PATCH` active-only).
  - **F08**: `assignmentView` includes `linemanUsername`.
  - **F09**: Absence CSV export uses filename `absences-booth-${boothId}-${month}.csv` and adds `boothId`, `boothName`, and `customerRef` columns.
  - **F19**: `OwnerReportService.dashboard()` isolates `absenceReport()` failures into `absenceOverview: null` and `monthlyError: { code, message, ... }` (surfacing `details.rule` such as `'REPORT_INCONSISTENT'`) while returning intact daily figures.
- **F07, `TC-142` SPA Fallback, & `TC-135`/`TC-136` Backup/Restore** (`server/src/index.js`, `server/src/app.js`, `services/backupService.js`, `server/scripts/restore-db.js`): `index.js` attaches `server.on('error', ...)` to handle bind errors cleanly and close `db`; `app.js` serves `client/dist` static assets and non-`/api` `GET`/`HEAD` SPA fallback after `/api` so unknown API routes and retired `/api/system/backups*` always return JSON `404`. `backupService.js` adds `kind: 'auto'` pruning to the newest 14 automatic copies per database; `server/scripts/restore-db.js` validates SQLite integrity, FK checks, `IC-01..25`, and offline target exclusivity before atomic rename restore.

### 2.3 Frontend Application & Client Tests (`client/src/`, `client/tests/`)
- **F01, F10, F14, F15, F18, F21 Customer Directory & Detail** (`features/management/ManagementUI.jsx`, `CustomerPages.jsx`): `ResourceState` accepts render-function children so `CustomerDetailPage` never evaluates `quantities.data.items` or `history.data` while loading/errored (`F01`). Normalized eligibility dates (`normalizeDate`) so clearing date falls back consistently to `businessDate` (`F21`). Distinguished `openService` from `scheduledReactivation` (`F18`). Persisted directory filters in `useSearchParams` and `location.state.backSearch` (`F10`). Generated/reused per-attempt `Idempotency-Key` on registration retries (`F14`). Added `rowVersion` + `"Reload latest record"` on `409 VERSION_CONFLICT` and dirty modal close confirmation (`F15`).
- **F13 & F23 Session Synchronization & Recovery** (`lib/api.js`, `features/auth/AuthContext.jsx`, `App.jsx`, `features/workspace/WorkspacePage.jsx`): Attached `X-DairyTrack-Actor` on authenticated mutations, including an explicit actor header on sign-out; added `BroadcastChannel('dairytrack_auth')` + `localStorage` sync, `focus`/`visibility`/60s background `/auth/me` revalidation (including `businessDate` rollover), non-destructive `actorMismatch` / `reauthRequired` recovery banners (`SessionGuardBanner`), and dirty modal close guard in `BoothForm`.
- **F02, F03, F04, F11, F16, F20, F22 Daily Round & Correction Workflows** (`main.jsx`, `App.jsx`, `features/operations/{RoundPage,RoundFields,CorrectionPage}.jsx`): Migrated router to `createBrowserRouter` + `RouterProvider`; implemented `useUnsavedWarning` (`useBlocker` + `beforeunload`, `F03`). Switched return recheck state to server `state.round.returnRecheckRequired` (`F02`). Added confirmation when clearing a saved nonzero return to explicit zero (`F04`). Keyed `StepEditor` by `${step}:${revision}` and added `onBlur` autosave (`handleFieldBlur`) for `absences` and `extra-sale` (`F16`). Added `boothName` on round/correction headers (`F11`), `CUS-` search/labels, `All` / `Absent only` filters, `Unmarked (provisional)` status, `No extra sale` shortcut, and distinct `Assigned deliveryman` / `Submitted by` attribution (`F08`, `F20`, `F22`).
- **F05, F06, F08, F09, F19 Settings, Dashboard, Reports, & Staff** (`features/management/{CataloguePage,PeoplePages}.jsx`, `features/dashboard/Dashboard.jsx`, `features/operations/ReportsPages.jsx`, `features/lineman/LinemanPage.jsx`): Wired `SettingsPage` to `GET /booths/:boothId/integrity` (`F05`); fetched `?includeInactive=true` territories on inactive booths (`F06`); added `displayName (username)` and `CUS-` filter/display (`F08`); updated CSV download filename and `.print-report` totals/booth heading (`F09`); rendered daily dashboard alongside `monthlyError` + Retry (`F19`); consolidated `/lineman/territories` fetch in `LinemanLayout`. Added `client/tests/api.test.mjs`.

---

## 3. Automated & Browser Verification Evidence

The automated suites ran on the final working tree using disposable databases where applicable. The interactive provisioning result comes from the earlier accepted PTY run.

| Suite / Check | Command | Result |
|---|---|---|
| Backend | `npm --prefix server test` | **59/59 pass**, zero failures/skips |
| Client unit tests | `node --test client/tests/*.mjs` | **16/16 pass**, zero failures/skips |
| Client production build and lint | `npm --prefix client run build && npm --prefix client run lint` | Build pass; zero lint errors, 29 warnings |
| API, CLI, browser and scale | `node --test --test-concurrency=1 tests/*.mjs` | **24/24 pass**, zero failures/skips; 11 browser workflows passed |
| Provisioning CLI | Temporary PTY and disposable database | Prior pass; password stayed hidden |
| TC-174 scale | Synthetic 50 territories, 600 customers, 54,800 rounds | Dashboard 47.6 ms, report 37.8 ms, reconciliation 9.1 ms on this host |

**No weakened assertions:** Baseline service assertions are retained. `server/tests/db/tenant-migration.test.js` scopes its migration-003 snapshot test to `targetVersion: 3` while preserving all existing assertions; `server/tests/db/migration-004.test.js` independently verifies `[1,2,3,4]` migration, idempotency, and booth integrity isolation.

---

## 4. Strict Boundaries Verified

- **UI/UX hold preserved:** no visual redesign was undertaken. Functional interface components and styles changed for validation, interaction and responsive behavior. The separate refinement prompt remains available.
- **Existing databases untouched:** test harnesses used temporary directories. Test results and commands show no test target pointed at `data/milk.db` or `data/milk-dev.db`.
- **Clean git hygiene:** No commits, pushes, merges or deployments were executed. All original batches and later implementation changes remain in the working tree.

---

### Proposed functional Git checkpoint

Include the tracked and untracked implementation under `client/src/`, `client/public/theme-init.js`, the changed client entry point and client package files, and `client/tests/`. Include the changes under `server/src/` (including migration 004), `server/scripts/restore-db.js`, `server/tests/`, and the root `tests/` directory with its harness. These files build the app and reproduce the acceptance evidence together.

Include the three final reports, the historical `FUNCTIONAL_AUDIT.md` and the three existing Batch 6 handoffs for continuity with the tracked Batch 1–5 handoffs. Exclude the empty root `package.json` and dependency-free root lockfile. The client and server use their own manifests. Databases, SQLite sidecars, backups, build output, installed dependencies and the held design material stay outside this checkpoint. The review left the index untouched.

## 5. Limitations, Coverage Boundaries, & Unresolved Decisions

### 5.1 Verification limits
- The full visual review across light/dark themes, viewport combinations, and the project's accessibility checklist belongs to the explicitly held Phase 6D.3. Functional interaction fixes were made where required for safe operation.
- The TC-174 timing is from this development host. The specified lab computer was not available for measurement.
- Chrome CDP was used. Edge, Android Chrome and iOS Safari were not run.
- Automated lint has 29 warnings, mainly React component export and JSX list-key warnings. They do not fail the build, but should be reviewed as maintenance work.
- Automatic backups run from the application process. The scheduler creates one snapshot per business day and retains 14 automatic copies per database. If the application is stopped all day, it cannot create that day's automatic copy.

### 5.2 Operational requirements
Restore is an offline maintenance operation. Stop the server and all database writers first. The restore command validates the source, keeps a safety copy outside the project tree, clears restored sessions and atomically installs the database. Users must sign in again and review changes made after the snapshot.
### 5.3 Non-Blocking Code Notes
Booth-scoped integrity checks are bounded to the selected booth and workspace catalogue. Global SQLite foreign-key and single-owner checks remain system-wide checks and are available through the maintenance integrity command.

### 5.4 Unresolved Decisions & Deferred Phase (`Phase 6D.3`)
- **Open project decisions retained** (`VALIDATION_AND_CHANGELOG.md`, `01_PROJECT_SPECIFICATION.md`): `OD-001` (future hosted/remote multi-device deployment deferred; current scope is local lab SQLite), `OD-003`, `OD-009` / `OD-016` (customer transfer effective-date & current-membership conservative defaults under `AD-004`), `OD-012`, and `OD-015` (overdue draft vs staff offboarding conflict operationally resolved under `F17` by allowing access suspension/territory deactivation past `delivery_date < today` while keeping historical draft data intact).
- **Phase 6D.3 Visual & Interaction Refinement (Deferred)**: Remaining visual/interaction work (full visual/design refinement and comprehensive accessibility review, and full 60-combination Light/Dark/Desktop/Mobile accessibility & visual audit) stays cleanly gated for Phase 6D.3 per `DAIRYTRACK_CODEX_HANDOFF.md` and `docs/dairytrack/DAIRYTRACK_UIUX_REFINEMENT_PROMPT.md`.

---

## 6. Local Execution & Maintenance Instructions

### 6.1 Configuration Environment Variables (`server/src/config/index.js`)
- `PORT` (default `3000`)
- `DB_PATH` (default `<repo>/data/milk.db`)
- `BACKUP_DIR` (default `../milk-backups`)
- `BUSINESS_TZ` (default `Asia/Kolkata`)
- `OWNER_IDLE_HOURS` (default `8`, max `168`)
- `LINEMAN_IDLE_HOURS` (default `12`, max `168`)

### 6.2 Build, Start, & Test Commands (from repository root)
- **Build frontend SPA bundle** (served automatically by Express when `client/dist/index.html` exists):
  ```bash
  npm --prefix client run build
  ```
- **Start production server** (migrations run on startup; bind errors log cleanly without crashing on `server.address()`):
  ```bash
  npm --prefix server start
  ```
- **Run unit, integration, & browser verification suites** (all suites use isolated temp DBs in `os.tmpdir()`):
  ```bash
  npm --prefix server test
  npm --prefix client run lint
  node --test client/tests/*.mjs
  node --test --test-concurrency=1 tests/*.mjs   # uses the production build and local Chrome
  ```

### 6.3 Administrator CLI Maintenance Commands (from repository root)
- **Seed synthetic multi-tenant development fixture** (refuses non-dev/demo filenames, symbolic links, or non-empty databases):
  ```bash
  DB_PATH=/path/to/milk-dev.db node server/scripts/seed-demo.js
  ```
- **Provision workspace & initial owner account** (interactive TTY required; target DB must have migration `003`+ applied):
  ```bash
  DB_PATH=/path/to/milk.db node server/scripts/create-workspace.js
  ```
- **Run all 25 global SQLite + business integrity checks (`IC-01`–`IC-25`)**:
  ```bash
  DB_PATH=/path/to/milk.db node server/scripts/check-integrity.js
  ```
- **Create verified online SQLite backup (`VACUUM INTO`, external `BACKUP_DIR` outside project root; auto backups retain latest 14)**:
  ```bash
  DB_PATH=/path/to/milk.db BACKUP_DIR=/path/outside/repo/milk-backups node server/scripts/backup-db.js
  ```
- **Restore verified backup into stopped target database** (validates SQLite integrity, FK checks, `IC-01`–`IC-25`, and offline target exclusivity):
  ```bash
  DB_PATH=/path/to/milk.db node server/scripts/restore-db.js /path/to/backup.db
  ```
