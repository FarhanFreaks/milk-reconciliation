# DairyTrack v0.8.0 — Functional Acceptance Matrix

**Date:** 14 December 2026  
**Baseline:** `v0.8.0` specification (`docs/dairytrack/01_PROJECT_SPECIFICATION.md`, `02_DESIGN_AND_EXECUTION.md`, `03_BLUEPRINT.json`)  
**UI/UX Hold:** Phase 6D.3 visual refinement (`docs/dairytrack/DAIRYTRACK_UIUX_REFINEMENT_PROMPT.md`) remains explicitly on hold.

## Verification Evidence Summary

| Suite / Check | Result | Scope & Evidence |
|---|---|---|
| Server unit, API, migration, and security tests | **59/59 PASS** (0 fail, 0 skip) | `cd server && npm test`; isolated SQLite databases, migration 004 compatibility and rollback coverage, auth, tenant isolation, reports, maintenance. |
| Client unit tests | **16/16 PASS** (0 fail, 0 skip) | `node --test client/tests/*.mjs`. |
| Production build and lint | **PASS** | `npm --prefix client run build`; `npm --prefix client run lint`, zero errors and 29 warnings. |
| Isolated API, CLI and Chrome CDP and scale workflows | **24/24 PASS** (0 fail, 0 skip) | `node --test --test-concurrency=1 tests/*.mjs`; 50-territory, 600-customer, three-year benchmark included. |
| Headless browser coverage | **11 workflows PASS** | Eight workflows in `tests/browser-e2e.test.mjs` and three in `tests/customer-browser.test.mjs` cover customer create/replay/edit/history/transfer, shared-tab isolation, round editing and return recheck, owner correction, print and CSV, mobile reconciliation, expired-session recovery. |
| Interactive operator provisioning | **PASS** | Prior temporary PTY run; confirmed password did not echo or appear in child output and owner account was created in a disposable database. |
| Business/demo databases | **PRESERVED** | All tests used temporary databases. No writes were directed at `data/milk.db` or `data/milk-dev.db`. |

## Classification Key

- **`PASS`**: Accepted in the scope of the cited evidence. Rows identify service, HTTP, CLI, browser or source checks.
- **`PARTIAL`**: Underlying server/API/logic implemented and passing automated tests, but interactive TTY/browser/scale/visual subpaths remain unexecuted (explicitly noted).
- **`NOT TESTED`**: No runtime evidence was collected for the item. Static inspection and API coverage are identified separately where relevant.

### Disposition of remaining entries

Seven NFR rows remain PARTIAL. NFR-002, 011, 012 and 013 await the timed usability, viewport, touch and accessibility review in the held UI/UX phase. NFR-007 and 008 require the target lab machine for driver compatibility and performance. NFR-016 requires Edge desktop, Android Chrome and iOS Safari. Chrome's mobile viewport evidence is emulation.

There are no FAIL, MISSING, BLOCKED or NOT TESTED status rows in this matrix. The earlier `FUNCTIONAL_AUDIT.md` records pre-remediation observations. F12 remains deferred visual work. The two system-only integrity checks run through the global CLI.

---

## 1. Business Rules (`BR-001`–`BR-036`)

| ID | Rule | Status | Evidence & Notes |
|---|---|---|---|
| `BR-001` | Territory-based organization (booth-scoped, immutable ownership) | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-002` | Deliveryman automatically resolves assigned territory | **PASS** | `auth-foundation.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-003` | Customer daily quantity (packet-only, integer ml) | **PASS** | `customers.test.js`, `management.test.mjs`, `api-isolation-and-workflows.test.mjs` |
| `BR-004` | Milk allocation (sum of eligible regular packets) | **PASS** | `daily-rounds.test.js`, `owner-reports.test.js` |
| `BR-005` | Morning delivery & same-day round | **PASS** | `daily-rounds.test.js`, `browser-e2e.test.mjs` |
| `BR-006` | Full or partial absence | **PASS** | `daily-rounds.test.js`, `browser-e2e.test.mjs` |
| `BR-007` | Absence-only recording; unmarked = full delivery only after submit | **PASS** | `daily-rounds.test.js`, `RoundFields.jsx` (`Unmarked (provisional)`) |
| `BR-008` | Extra sale of undelivered milk (one aggregate, bounded per preset) | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-009` | Milk return occurs after territory round | **PASS** | `daily-rounds.test.js`, `browser-e2e.test.mjs` |
| `BR-010` | Return quantity measured independently at shop | **PASS** | `daily-rounds.test.js`, `RoundFields.jsx` |
| `BR-011` | Deliveryman records returned quantity product-wise | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-012` | Return verification (expected = undelivered − extra; difference = actual − expected) | **PASS** | `daily-rounds.test.js`, `owner-reports.test.js` |
| `BR-013` | Owner oversight (selected booth dashboard) | **PASS** | `owner-reports.test.js`, `browser-e2e.test.mjs` |
| `BR-014` | Deliveryman cannot correct submitted records | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-015` | Owner corrections | **PASS** | API, database and browser correction workflow verified; original deliveryman attribution preserved. |
| `BR-016` | Customer deactivation preserving history | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-017` | Historical quantity consistency | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-018` | Collection cycle (16th–15th -> prior month) | **PASS** | `owner-reports.test.js`, `format.test.mjs` |
| `BR-019` | Absence reduction reference month (round booth scoped) | **PASS** | `owner-reports.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-020` | Monthly report is informational | **PASS** | API totals, browser filtered print and booth/month CSV download verified. |
| `BR-021` | Daily round completed within its business day | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` (IST midnight rollover) |
| `BR-022` | Simple territory/booth change preserving history | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-023` | Customer reactivation on same record | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-024` | Mandatory return entry & recheck before submission | **PASS** | `phase2-regressions.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `BR-025` | Owner-submitted round: responsible deliveryman & actual submitter | **PASS** | `daily-rounds.test.js`, `ReportsPages.jsx`, `RoundFields.jsx` |
| `BR-026` | Owner-maintained workspace product/pack catalogue | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-027` | English-only interface | **PASS** | Verified across `client/src/` & `server/src/` |
| `BR-028` | One deliveryman, one active territory | **PASS** | `master-data.test.js`, `migration-004.test.js` |
| `BR-029` | Reopened rounds excluded until resubmitted | **PASS** | `owner-reports.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-030` | Deliveryman entry scope & preserved logged details | **PASS** | `daily-rounds.test.js`, `master-data.test.js` |
| `BR-031` | Independent business workspaces | **PASS** | `security-regression.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `BR-032` | Booth-level operational separation | **PASS** | `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `BR-033` | Account provisioning & automatic deliveryman context | **PASS** | Isolated interactive provisioning CLI and deliveryman workflow verified. |
| `BR-034` | Simple customer movement within workspace | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-035` | One shared catalogue per workspace | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `BR-036` | Separate platform maintenance & owner access (`API-038` vs CLI) | **PASS** | `cli-maintenance.test.mjs`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |

---

## 2. Functional Requirements (`FR-001`–`FR-034`)

| ID | Requirement | Status | Evidence & Notes |
|---|---|---|---|
| `FR-001` | Owner authentication | **PASS** | `auth-foundation.test.js`, `security-regression.test.js`, `browser-e2e.test.mjs` |
| `FR-002` | Deliveryman authentication & auto-context | **PASS** | `auth-foundation.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `FR-003` | Territory management | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-004` | Deliveryman management & assignment | **PASS** | `master-data.test.js`, `phase2-regressions.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-005` | Territory authorization | **PASS** | `auth-foundation.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-006` | Customer management | **PASS** | `customers.test.js`, `phase2-regressions.test.js`, `browser-e2e.test.mjs` |
| `FR-007` | Effective-dated customer quantity change | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-008` | Daily territory round | **PASS** | `daily-rounds.test.js`, `browser-e2e.test.mjs` |
| `FR-009` | Absence-only undelivered quantity entry | **PASS** | `daily-rounds.test.js`, `browser-e2e.test.mjs` |
| `FR-010` | Aggregate extra-milk sale quantity | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-011` | Expected return calculation | **PASS** | `daily-rounds.test.js`, `operations.test.mjs` |
| `FR-012` | Actual return submission | **PASS** | `daily-rounds.test.js`, `browser-e2e.test.mjs` |
| `FR-013` | Return reconciliation | **PASS** | `owner-reports.test.js`, `browser-e2e.test.mjs` |
| `FR-014` | Daily submission & lock | **PASS** | `daily-rounds.test.js`, `phase2-regressions.test.js`, `browser-e2e.test.mjs` |
| `FR-015` | Owner reopen, review & correction | **PASS** | API/database and interactive browser correction verified, including attribution preservation. |
| `FR-016` | Customer deactivation preserving history | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-017` | Missing submission distinction | **PASS** | `owner-reports.test.js`, `browser-e2e.test.mjs` |
| `FR-018` | Monthly absence report | **PASS** | `owner-reports.test.js`, `owner-reports-api.test.js`, `browser-e2e.test.mjs`. November fixture has 7 customer-days, 7,000 ml full, 2,000 ml partial and 9,000 ml combined. |
| `FR-019` | Collection-period mapping | **PASS** | `owner-reports.test.js`, `format.test.mjs` |
| `FR-020` | Monthly report filtering | **PASS** | `owner-reports.test.js`, `browser-e2e.test.mjs` |
| `FR-021` | Quantity integrity validation | **PASS** | `daily-rounds.test.js`, `management.test.mjs` |
| `FR-022` | Local persistence & backup | **PASS** | `cli-maintenance.test.mjs` (`backup-db`, `restore-db`, `check-integrity`), `api-isolation-and-workflows.test.mjs` |
| `FR-023` | Report print/export | **PASS** | Browser verified booth/month CSV download and print rendering, including filtered customer totals. |
| `FR-024` | Owner operational dashboard | **PASS** | `owner-reports.test.js`, `phase2-regressions.test.js`, `browser-e2e.test.mjs` |
| `FR-025` | Product-wise returned milk breakdown | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-026` | Owner-managed scalable return catalogue | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-027` | Account & password management | **PASS** | `auth-foundation.test.js`, `security-regression.test.js` |
| `FR-028` | Deliveryman read-only round history | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-029` | Customer territory transfer | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-030` | Customer reactivation | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-031` | Owner-submitted round for absent deliveryman | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `FR-032` | Workspace booth management | **PASS** | `security-regression.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `FR-033` | Administrator provisioning | **PASS** | Provisioning CLI exercised in a temporary PTY and database; password input stayed hidden. |
| `FR-034` | Tenant & booth isolation | **PASS** | `security-regression.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |

---

## 3. Non-Functional Requirements (`NFR-001`–`NFR-017`)

| ID | Requirement | Status | Evidence & Notes |
|---|---|---|---|
| `NFR-001` | Offline operation (bundled Manrope/assets) | **PASS** | `vite build` passes; `app.js` serves `client/dist`; offline round retry tested in `browser-e2e.test.mjs`. |
| `NFR-002` | Usability | **PARTIAL** | Functional round & shortcuts implemented; full timed human/UX phase 6D.3 on hold. |
| `NFR-003` | Data integrity | **PASS** | `migration-004.test.js`, `cli-maintenance.test.mjs`, `api-isolation-and-workflows.test.mjs` |
| `NFR-004` | Authorization | **PASS** | `security-regression.test.js`, `api-isolation-and-workflows.test.mjs` |
| `NFR-005` | Reliability | **PASS** | `F01`/`F03`/`F14`/`F16`/`F23` fixed; `browser-e2e.test.mjs` offline retry & Back-block verified. |
| `NFR-006` | Maintainability | **PASS** | `workspace.js` SQL extracted (`F24`); `oxlint` 0 errors; `ResourceState` & `api.js` cleaned up. |
| `NFR-007` | Runtime compatibility | **PARTIAL** | Node 22.22.2 and the SQLite driver passed on this host. TC-141 also requires the target lab computer. |
| `NFR-008` | Performance | **PARTIAL** | TC-174 50 territories, 600 customers, 54,800 rounds. Dashboard 47.6 ms, monthly report 37.8 ms, reconciliation 9.1 ms on this host; indexed lookup verified. Target lab hardware not benchmarked. |
| `NFR-009` | Backup & restore | **PASS** | Startup and 15-minute scheduler ensure a business-day backup, retain 14 automatic copies, validate restore and preserve a safety snapshot. Operators must stop writers before restore. |
| `NFR-010` | Privacy | **PASS** | Scoped queries, hashed sessions, redacted logs, booth integrity sample redaction (`api-isolation-and-workflows.test.mjs`). |
| `NFR-011` | Responsive layout | **PARTIAL** | `390x844` mobile reconciliation verified in `browser-e2e.test.mjs`; full 60-combination visual audit held for 6D.3. |
| `NFR-012` | Touch & input ergonomics | **PARTIAL** | `base.css` 44px targets & numeric inputs retained; full visual/touch audit held for 6D.3. |
| `NFR-013` | Accessibility | **PARTIAL** | Keyboard focus, `aria-label`/`role="status"`/`role="alert"` preserved; screen-reader & full contrast audit held for 6D.3. |
| `NFR-014` | Business date handling | **PASS** | `Asia/Kolkata` server clock & midnight rollover verified in `api-isolation-and-workflows.test.mjs`. |
| `NFR-015` | Concurrent use safety | **PASS** | `WAL`, `rowVersion` (`F15`), `Idempotency-Key` (`F14`), `X-DairyTrack-Actor` (`F13`) verified. |
| `NFR-016` | Browser support | **PARTIAL** | Verified in headless Google Chrome CDP; Edge/Android/iOS Safari not tested in this environment. |
| `NFR-017` | English-only interface | **PASS** | Verified across UI and API messages. |

---

## 4. API Operations (`API-001`–`API-048`)

| ID | Method & Path | Status | Evidence |
|---|---|---|---|
| `API-001` | `POST /api/auth/owner/login` | **PASS** | `auth-foundation.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `API-002` | `POST /api/auth/logout` | **PASS** | `auth-foundation.test.js`, `browser-e2e.test.mjs` |
| `API-003` | `GET /api/auth/me` | **PASS** | `auth-foundation.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-004` | `POST /api/auth/change-password` | **PASS** | `auth-foundation.test.js`, `security-regression.test.js` |
| `API-005` | `GET /api/lineman/territories` | **PASS** | `auth-foundation.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-006` | `GET /api/booths/:boothId/territories` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `API-007` | `POST /api/booths/:boothId/territories` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-008` | `PATCH /api/booths/:boothId/territories/:id` | **PASS** | `master-data.test.js`, `phase2-regressions.test.js` |
| `API-009` | `GET /api/booths/:boothId/linemen` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-010` | `POST /api/booths/:boothId/linemen` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-011` | `PATCH /api/booths/:boothId/linemen/:id` | **PASS** | `master-data.test.js`, `phase2-regressions.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-012` | `POST /api/booths/:boothId/linemen/:id/reset-password` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-013` | `GET /api/booths/:boothId/territory-assignments` | **PASS** | `master-data.test.js`, `phase2-regressions.test.js` |
| `API-014` | `POST /api/booths/:boothId/territory-assignments` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-015` | `PATCH /api/booths/:boothId/territory-assignments/:id` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-016` | `GET /api/booths/:boothId/customers` | **PASS** | `customers.test.js`, `browser-e2e.test.mjs` |
| `API-017` | `POST /api/booths/:boothId/customers` | **PASS** | `customers.test.js`, `phase2-regressions.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-018` | `PATCH /api/booths/:boothId/customers/:id` | **PASS** | `customers.test.js`, `phase2-regressions.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-019` | `POST /api/booths/:boothId/customers/:id/deactivate` | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-020` | `GET /api/booths/:boothId/customers/:id/quantity-history` | **PASS** | `customers.test.js`, `browser-e2e.test.mjs` |
| `API-021` | `POST /api/booths/:boothId/customers/:id/quantity-history` | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-022` | `GET /api/booths/:boothId/daily-rounds` & `GET /api/daily-rounds` | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `API-023` | `POST /api/booths/:boothId/daily-rounds` & `POST /api/daily-rounds` | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-024` | `PUT /api/booths/:boothId/daily-rounds/:id` & `PUT /api/daily-rounds/:id` | **PASS** | `daily-rounds.test.js`, `phase2-regressions.test.js`, `browser-e2e.test.mjs` |
| `API-025` | `POST /api/booths/:boothId/daily-rounds/:id/submit` & `POST /api/daily-rounds/:id/submit` | **PASS** | `daily-rounds.test.js`, `phase2-regressions.test.js`, `browser-e2e.test.mjs` |
| `API-026` | `POST /api/booths/:boothId/daily-rounds/:id/reopen` | **PASS** | `owner-reports.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-027` | `POST /api/booths/:boothId/daily-rounds/:id/owner-correction` | **PASS** | `owner-reports.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-028` | `GET /api/lineman/rounds` | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-029` | `GET /api/booths/:boothId/daily-rounds/:id` & `GET /api/daily-rounds/:id` | **PASS** | `daily-rounds.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-030` | `GET /api/workspace/return-presets` & `GET /api/return-presets` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-031` | `POST /api/workspace/return-presets` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-032` | `PATCH /api/workspace/return-presets/:id` | **PASS** | `master-data.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-033` | `GET /api/booths/:boothId/reconciliation` | **PASS** | `owner-reports.test.js`, `browser-e2e.test.mjs` |
| `API-034` | `GET /api/booths/:boothId/reports/absences` | **PASS** | `owner-reports.test.js`, `browser-e2e.test.mjs` |
| `API-035` | `GET /api/booths/:boothId/reports/absences/export` | **PASS** | `owner-reports.test.js`, `phase2-regressions.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-036` | `GET /api/booths/:boothId/dashboard` | **PASS** | `owner-reports.test.js`, `phase2-regressions.test.js`, `browser-e2e.test.mjs` |
| `API-037` | `GET /api/system/health` | **PASS** | `health.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-038` | `GET /api/booths/:boothId/integrity` | **PASS** | `migration-004.test.js`, `phase2-regressions.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `API-039..041` | Retired backup endpoints (`/api/system/backups*`) | **PASS** | Unmounted (`404 NOT_FOUND`) verified in `security-regression.test.js` & `api-isolation-and-workflows.test.mjs` |
| `API-042` | `POST /api/booths/:boothId/customers/:id/transfer` | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-043` | `POST /api/booths/:boothId/customers/:id/reactivate` | **PASS** | `customers.test.js`, `api-isolation-and-workflows.test.mjs` |
| `API-044` | `GET /api/booths/:boothId/customers/:id/history` | **PASS** | `customers.test.js`, `browser-e2e.test.mjs` |
| `API-045` | `POST /api/auth/lineman/login` | **PASS** | `auth-foundation.test.js`, `api-isolation-and-workflows.test.mjs`, `browser-e2e.test.mjs` |
| `API-046` | `GET /api/workspace/booths` | **PASS** | `auth-foundation.test.js`, `security-regression.test.js`, `browser-e2e.test.mjs` |
| `API-047` | `POST /api/workspace/booths` | **PASS** | `security-regression.test.js`, `browser-e2e.test.mjs` |
| `API-048` | `PATCH /api/workspace/booths/:boothId` | **PASS** | `security-regression.test.js`, `api-isolation-and-workflows.test.mjs` |

---

## 5. Screen Families (`UI-01`–`UI-14`)

| ID | Screen Family | Status | Evidence & Notes |
|---|---|---|---|
| `UI-01A` | Owner login (`/owner/login`) | **PASS** | `browser-e2e.test.mjs` (`F13`, `F01`, `F05` journeys) |
| `UI-01B` | Deliveryman login (`/lineman/login`) | **PASS** | `browser-e2e.test.mjs` (`F02`/`F16` two-actor journey) |
| `UI-02` | Owner dashboard | **PASS** | `browser-e2e.test.mjs` (daily totals rendered alongside `monthlyError` `F19`) |
| `UI-03` | Territories | **PASS** | Browser created a territory and confirmed it was saved. |
| `UI-04` | Deliverymen & assignments | **PASS** | Browser created a deliveryman, assigned the new territory and confirmed persistence. |
| `UI-05` | Customers directory & registration | **PASS** | `browser-e2e.test.mjs` (`F21` blank date, search, `F10` filter restore, `View / manage` navigation) |
| `UI-06` | Customer detail & quantity/service history | **PASS** | Browser verified history, quantity change, stale edit conflict/reload, scheduled resumption and booth transfer. |
| `UI-07` | Deliveryman home & history | **PASS** | `browser-e2e.test.mjs` (auto-resolved assignment, round entry); `/lineman/territories` deduplicated. |
| `UI-08` | Daily round entry | **PASS** | `browser-e2e.test.mjs` (`F16` blur autosave & offline retry, `F04` zero-clear confirm, `F03` Back-block) |
| `UI-09` | Round review & submission | **PASS** | `browser-e2e.test.mjs` (`F02` cross-actor `returnRecheckRequired` blocks Submit until re-saved) |
| `UI-10` | Daily reconciliation | **PASS** | `browser-e2e.test.mjs` (mobile `390x844` attribution `F20`) |
| `UI-11` | Owner correction (`/reconciliation/:roundId/correct`) | **PASS** | Browser reopened and corrected a submitted round, then verified preserved deliveryman attribution and database state. |
| `UI-12` | Monthly absence report | **PASS** | Browser verified booth/month totals, filtered print view and CSV download content. |
| `UI-13` | Settings, catalogue & account | **PASS** | `browser-e2e.test.mjs` (`F05` Settings `Data integrity` panel calling `API-038`); catalogue API verified. |
| `UI-14` | Workspace & booth selection (`/owner/workspace`) | **PASS** | `browser-e2e.test.mjs` (`F13` two-tab booth create blocked on actor mismatch) |

---

## 6. Integrity Checks (`IC-01`–`IC-25`)

| ID | Check | Global CLI (`check-integrity.js`) | Booth-Scoped `API-038` (`runBoothIntegrityChecks`) |
|---|---|---|---|
| `IC-01`–`IC-10` | Round, absence, extra-sale, return, & allocation arithmetic invariants | **PASS** | **PASS** (scoped to `boothId`) |
| `IC-11` | SQLite `PRAGMA foreign_key_check` & `quick_check` | **PASS** | Omitted by design (`AD-009`: system-only) |
| `IC-12`–`IC-19` | Membership, service period, quantity snapshot, & preset immutability invariants | **PASS** | **PASS** (scoped to `boothId` / workspace catalogue) |
| `IC-20` | Single-owner-per-workspace invariant | **PASS** | Omitted by design (`AD-009`: workspace/platform) |
| `IC-21` | Booth/workspace ownership consistency | **PASS** | **PASS** (scoped to `boothId`) |
| `IC-22` | Customer child workspace & ownership integrity | **PASS** | **PASS** (note: `JOIN customers c` makes `c.id IS NULL` branch unreachable under FKs) |
| `IC-23`–`IC-25` | Round booth/territory/assignment & child workspace consistency | **PASS** | **PASS** (scoped to `boothId`) |
