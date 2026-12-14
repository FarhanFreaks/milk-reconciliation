# DairyTrack · Phase 6D.1 extended functional and implementation audit

14 December 2026 · develop at b46c7f5 plus the existing working tree · Approval required

**Hold operational acceptance.** Two new tests changed the priority of the work. An old owner form saved into the next owner's workspace on a shared browser. One customer registration produced two independently valid delivery requirements after a lost response. Both occurred on synthetic data. The original customer detail crash, cross-session return review failure and silent loss on history navigation also remain open.

| Priority | Business risk | Evidence |
|---|---|---|
| P0 | Work intended for one business can be applied to another | F13, Chrome, two owners, two tabs and database readback |
| P0 | One action can double the regular allocation without an integrity alarm | F14, two interrupted-response runs, HTTP and SQLite |
| P0 | Daily return can be accepted without the required recheck | F02, separate actor and session |
| P1 | Cannot manage customers reliably, protect edits or resolve certain overdue records | F01, F03, F08, F15–F18 |
| P1 | Integrity, reporting and operational accountability gaps | F05, F06, F09, F19–F20 |
| P2 | Remaining controls, supportability and efficiency | F04, F07, F10–F12, F21–F26 and §9 |

**Reading guide.** §§1–4 preserve baseline evidence and original findings. §5 and Appendix C give the updated acceptance ledger. §§6–7 record the initial plan and limitations. Appendix A lists HTTP routes. §§8–10 contain new executions, prototype traceability and extended findings. §11 is the consolidated plan for approval and supersedes the initial sequencing. Appendix B maps engineering requirements and business rules to tests. No implementation work has begun.

## 1. Scope and inventory

The handoff was read first. Authority is the active v0.8.0 specification §§0–1 and registries, design guide §§1–2, blueprint and validation/changelog under `docs/dairytrack/`, including retained packet, authentication and report rules. Batch 1–6C notes provide implementation context. Frozen Stitch exports and observations are reference material. The handoff defect numbers UI-01–05 are separate from the screen IDs below.

- The initial tree had six modified tracked client files and eleven untracked entries including the functional UI, tests, batch notes and root package files. A fresh checkout of HEAD alone cannot reproduce this audit. The later untracked audit file is excluded from these starting counts. No AGENTS.md found. Installation used existing server/client dependencies. Root package has no test script.
- Express mounts JSON API routes in `server/src/app.js` and `routes/index.js`. Authentication, live session, origin and scope middleware precede scoped services and SQLite repositories. Some SQL remains directly in routes and services. Three migrations, all 20 blueprint table names on clean seed, 25 global checks. CLI scripts cover provisioning, demo seed/activation, integrity and backup. No restore command or production SPA serving in Express was found.
- Client uses React function components, browser routes, Vite proxy, local Manrope, theme initialization, native dialogs and selects, credentialed relative fetch, scoped URL reads and separate CSV download. No browser suite was found. Existing client tests cover format, management and round helpers.
- Review covered route and control wiring, schema, scripts, test assertions and selected runtime journeys. This is not exhaustive interaction, field-by-field payload, visual or security certification. No application edits, dependency additions, commits, push or deployment.

## 2. Executed evidence

Node 22.22.2, Chrome 159 headless with a separate temporary profile, local Express 38761, Vite 38762, Chrome DevTools protocol 38763. Fresh seeded temporary SQLite databases, separate temporary backup directory, synthetic account hashes and mandatory first change through normal login. No access to the contents of the original databases was necessary. Browser scenarios used successive states of a disposable fixture, including one synthetic phone, an inactive second booth and newly created records. The A1 benchmark used independent clean test seeds.

| Run | Result and observation |
|---|---|
| B · server, npm test | Initial sandbox exit 1, 9 file groups OK and 7 HTTP groups failed to bind. Health test showed listen EPERM. Rerun with loopback permission exit 0, **44/44**, 0 skipped, 13.24 s. B numbers below refer to TAP order in this run. |
| C · client, node --test tests/*.mjs | Exit 0, 3 file groups. Recount with node --experimental-test-isolation=none --test tests/*.mjs showed **14/14**, 0 skipped. |
| client, npm run build -- --outDir temporary-directory | Exit 0, 945 ms. JS 367.51 kB, CSS 28.98 kB before gzip. Output isolated to avoid replacing existing assets. |
| client, npm run lint | Exit 0, 28 warnings, including 16 JSX keys, 8 Fast Refresh, 2 effect state updates, 1 dependency and 1 unused variable. |
| M · server, node scripts/seed-demo.js, node scripts/check-integrity.js, node scripts/backup-db.js | Each exit 0 on fresh check-demo.db. IC-01–25 passed. Backup verifies SQLite and foreign keys. A separate VACUUM INTO copy with first round undelivered increased by 1 ml produced exit 1, IC-01 failingCount 1 as expected. No restore rehearsal. |
| H · temporary HTTP harness against real app | Exit 0. Registry-derived anonymous requests in Appendix A and authenticated isolation checks below. HTTP codes recorded separately from harness exit. |
| W · temporary Chrome automation | Initial sandbox Chrome socket failure. With loopback permission the nondefault proxy origin first returned 403. Setting APP_ORIGIN to the exact Vite origin allowed normal login. Used actual form events, DOM clicks, URL navigation, browser history, network events and runtime exceptions. Corrected initial automation selectors for the forced dialog, name and mobile sheet reset before scoring. No browser mocks. The four scored browser runs exited 0, including the runs that captured application exceptions. The temporary harness logged observations rather than asserting success. |
| S · node src/index.js with occupied PORT and fresh DB | Exit 1. Startup masked the bind error, F07. |

**Fixture evidence.** B35–40, `server/tests/services/owner-reports.test.js:70–101`, use a fixed 15 December business clock. A1 on 6 December has three active territories, two submitted and one missing. Submitted totals in ml were 14,825 allocated, 2,825 undelivered, 1,000 extra sold, 1,825 expected, 1,660 actual and **−165 difference**. Missing allocation preview 4,000 was excluded. A2 allocation was 500. Collection 16 December–15 January selected November with 7 complete days, 7,000 full ml, 2,000 partial ml, 9,000 combined and 5 customers. On 14 December the default reference is October. B35 checks the boundary, year rollover and leap February. No monetary calculation is warranted.

### Isolation and application security

- H issued 35 calls per principal covering every blueprint path containing :boothId plus the three retired paths. Owner A targeted booth 3 and owner B targeted booth 1. Each returned 34 × 404 and one 400. The latter was an empty rename body validated before lookup (`routes/workspace.js:24–27`). B1 separately asserts 404 for a well-formed foreign rename. The deliveryman received 31 × 403 and four 404s for missing integrity and retired operations. Empty writes establish rejection only. They do not test all valid foreign nested payloads.
- Owner A read round 1 through A1 with 200 and A2 with 404. A1 customer 1 history and quantities both returned 200. A2 exact reference returned zero rows. W showed “Booth not available” for /owner/booths/3/customers without fetching that roster. A1 → A2 selector requested A2 dashboard. No unauthorized data observed in these direct-ID tests. E1 subsequently reproduced a distinct shared-browser write problem. B2 uses test-only guard routes and is supplementary.
- B1–8 and B15–18 exercised role-specific login, disabled users, throttle and expiry, forced change, cookie and session rotation, origin rejection, logout, foreign IDs and assignments. B19–40 cover further service boundaries, transactional conflicts and snapshots. Auth routes set no-store. Session cookies use HttpOnly, SameSite Lax and Secure conditional on req.secure (`services/sessionService.js:39`). Local HTTP does not establish HTTPS deployment behavior. Password hashing and comparison covered by B41–44. No claim of exhaustive vulnerability testing.
- `App.jsx:24–44` keys by booth, resolves allowed booths and blocks inactive master screens. `lib/useResource.js:6–24` aborts superseded reads and compares URL/revision. The initial run did not cover delayed responses, identity changes or concurrent windows. E1 and E5 extend that evidence. Scope comes from live identity plus route, not a client-selected workspace.

## 3. Screen and control coverage

W denotes observed Chrome behavior. Other controls in the inventory were traced in source and remain **Not run** in Chrome unless explicitly described. B references give independent backend evidence. Paths below use the owner booth prefix unless specified.

| Screen and functions inspected | Runtime evidence and limits |
|---|---|
| UI-01A/B · /owner/login, /lineman/login · role links, username, visibility, validation, submit, forced current/new/confirm, sign out | W both login 200, password change 204, me 200, role homes. Owner account menu logout 204 → login. B1,16–18. Visibility and error focus not exercised. |
| Shared header · brand, six owner links, booth select/manage, profile, settings, appearance, mobile Dashboard/Reconcile/Reports/More, delivery Home/Round/Return/History, dialogs, retry/close | W Light/Dark/System changed preference, booth switch, Manage, More → Customers at 375 px. No full keyboard, outside-click, reload persistence or every-link pass. |
| UI-14 · /owner/workspace · first booth, add, rename, open, cancel | W multi-booth selector, one-active direct dashboard, Add booth 201. B1 verifies empty list, create/rename, duplicates and inactive rejection. Empty-state browser creation untested. |
| UI-02 · dashboard · date, territory, reference month, reset, mobile apply, attention links, all/attention/submitted, drilldowns, monthly overview | W A1 and A2 200. B36 figures above. Status-only filtering, deep-link combinations and stale monthly failures not exercised. |
| UI-03 · territories · search/status, add, rename, deactivate/reactivate, confirmation | W add 201, search and rename 200. B7,31 lifecycle and scoping. |
| UI-04 · linemen · search/status, add/edit, reset/confirm, deactivate/reactivate, assign, history filter and inclusive date edits | W add 201, search, assign new territory 201, reset 204. B7,32–33 overlap, revocation and date guards. F08. |
| UI-05 · customers · name/phone/reference, status, eligibility, territory, both resets, sheet, registration, packet counts, duplicate acknowledgement, manage | W filter evidence below. Duplicate prompt appeared, acknowledged POST to already submitted territory returned 409 consistent with lock. Separate editable territory registration 201 and count 17 → 18. B3,19. |
| UI-06 · customers/:id/quantity · directory return, edit name/phone, quantity history and packet changes, destination booth/territory/date/confirm, service periods, deactivate/reactivate | W **Fail** F01. All downstream browser edits **Blocked**. B19–24 independently verify quantities, service, transfer, drafts and rollback. |
| UI-07 · /lineman and history · assignment, open round, recent/own records, date bounds, details, view, retry | W home, current territories and dated history 200, account rendered. B30 own history. No-assignment UI untested. E4 later opened the submitted record through History. |
| UI-08 · round/:territoryId/:date · start, search, full/partial/clear, sale counts/note, independent returns, checkbox, back/step/save/reload | W owner start 201, Full, Clear, Partial/Edit count, save steps 200, empty sale, nonzero and zero returns. B25–30 packet pool, retained invalid sales, versions and overdue lock. E4 later verified a nonempty sale. F02–04. |
| UI-09 · review · saved totals, disclosures, reload, submit, cancel and confirm | W deliveryman confirmed mismatch, 200 and submitted summary. B4,28–29 stale writes, on-behalf submit and lock. F02. |
| UI-10 · reconciliation · day/range, territory, status, refresh, enter/continue/view/correct | W today and mobile date apply 6 December 200. B8,40. Complete range/status matrix untested. |
| UI-11 · reconciliation/:roundId/correct · reopen, packet sections, note, comparison, confirmation, reload and return | W round 186 reopen 200, review unchanged proposal and resubmit 200, version 6 → 8. B38–39 verify exclusion, original identity, roster, legacy and inactive cases. Edited browser proposal not run. |
| UI-12 · report · reference/collection, territory, customer ID, local find, warnings, details, refresh, print and CSV | W November and collectionStart=2026-12-16 200, CSV network 200, Chrome printToPDF produced nonempty output. Download saving disabled. Physical print, Print button dialog and PDF parity not verified. F06, F09. |
| UI-13 · settings, /owner/workspace/catalogue and account, /lineman/account · links, preset identity/order, edit/status/retire, password, integrity | W settings, catalogue and delivery account rendered, add preset 201. B34 dependency and identity guards. Integrity absent. Owner voluntary change and catalogue lifecycle not clicked. |

**Handoff UI-05 filter retest.** At 1440×960, A1 active had 17 customers. A seeded name, synthetic phone and CUS-0001 each returned 1, no-match 0, territory 1 returned 8, inactive 0, all 17, active on 2020-01-01 returned 0. Reset restored 17. Requests returned 200 with corresponding query fields. At 390×844 mobile Apply gave 1 by reference and outer Reset restored 17. At 375×812 after registration the sheet Reset then Apply restored 18. H also returned one for cus-1 and none for CUS-xyz. **General filter failure not reproduced.** No positive inactive browser match was established. E3 verified the service filter with an inactive record. A non-today date intentionally replaces Manage with reset guidance. Filter loss on remount is separate, F10.

## 4. Confirmed defects and incomplete functionality

High means a core workflow is blocked or operational facts may be lost or incorrectly confirmed. Medium means a required control, context or recovery path is missing. Low covers presentation and diagnostics with limited impact. Source findings describe deterministic omissions, not executed user incidents. Paths are relative to client/src or server/src.

### F01 · High · Customer detail crashes · W, high confidence

On desktop or mobile open Customers and select View / manage. Route /owner/booths/1/customers/4/quantity became blank. Search status=all&search=CUS-4 returned 200. Chrome reported “Cannot read properties of null (reading 'items')” at CustomerDetailPage, transformed line 1129. Expected loading, then current record and histories or recoverable error. In `features/management/CustomerPages.jsx:168–174,194–208` the customer enables dependent requests but JSX immediately evaluates quantities.data.items.map on source line 204. Children evaluate before `ManagementUI.jsx:14–19` can return Loading. The optional read on line 173 is safe. No history fetch is required for the crash. Gate the entire dependent subtree, including error/retry and reload transitions. Test delayed, empty and failed histories, direct URL, save and changed customer ID. TC-247.

### F02 · High · Return recheck lost across actors · W plus database, high confidence

Owner started territory 1 on 14 December, marked Full, saved, continued through sale, saved one 500 ml return, then cleared the absence and saved. A fresh deliveryman login opened review directly. Expected a mandatory recheck because the expected packet set changed. Instead Submit was enabled, confirmation returned 200 and round 186 persisted submitted at version 6 with expected 0, actual 500, difference +500 ml. A mismatch itself is legal. The failure is the missing recheck.

`features/operations/RoundPage.jsx:73–81,110–112,142–149` stores the flag by actor and path in sessionStorage. `services/roundPacketService.js:155–167` retains returnEntered on unrelated edits and `dailyRoundService.js:258–265` accepts it. A current rowVersion cannot prove review. Preserve physical counts and require server-visible acknowledgement after composition changes, including equal-volume substitutions, roster edits and fresh sessions. Agree persistence design before schema work.

### F03 · High · Browser history silently discards edits · W, high confidence

In owner territory 2 save through Review, use browser Back to Return, change a count to 2, verify “Unsaved changes”, then browser Forward. Review appeared without confirmation or PUT. Database still held explicit zero. Expected a discard decision. `RoundPage.jsx:30–45,156` intercepts anchor clicks and beforeunload only. Same-document history changes remount the keyed editor. Correction shares the hook (`CorrectionPage.jsx:23`). Correction and busy navigation are exposure paths, not separately reproduced. Test cancel, confirmed discard and pending completion on browser and mobile history.

### F04 · Medium · Return confirmation does not distinguish clearing · W, high confidence

In round 187 save a nonzero return, revisit Return, empty the last count, tick the same checkbox and continue. Two saves succeeded and the final database row was version 7, return_entered=1, actual 0. There was no specific confirmation that an existing physical return would be erased. Conversely a new nonzero count without the checkbox produced “Confirm actual returned packets, including an explicit zero” before sending a request. `RoundFields.jsx:45–48` resets a common checkbox and `RoundPage.jsx:94–102` applies it to every count. The explicit zero versus unfinished distinction works in B28. TC-271 still needs deliberate clear confirmation. Handoff UI-03 nonzero simplification belongs in 6D.3. Preserve recheck enforcement.

### F05 · High · API-038 and Settings integrity missing · H and source, high confidence

Authenticated owner GET /api/booths/1/integrity returned 404 instead of 200 with scoped checks. Settings exposes catalogue, account and booths only. `routes/index.js:14–24` falls through to NOT_FOUND. `features/management/CataloguePage.jsx:55–61` has no caller. `db/integrity.js:154–179` runs global queries and engine checks. Never expose that output to an owner. Design scoped evaluation and dependency handling before adding the route. Seed a failing other booth and workspace to prove counts and samples stay isolated. BR-036, AD-009, TC-145/324.

### F06 · Medium · Inactive booth historical territory selector empty · W, high confidence

Mark A2 inactive on the disposable fixture, select November in /owner/booths/2/report. Report GET succeeded but territory had one option, All territories. Expected historical territory choices. `features/operations/ReportsPages.jsx:22–23,74–80` suppresses the active-only master request and supplies an empty array. Reconciliation line 50 derives choices from already filtered results, risking a shrinking menu. Supply authorized historical options independently of result filters. Keep inactive writes forbidden. FR-020.

### F07 · Medium · Occupied port obscures startup error · S, high confidence

Run a second server on the occupied audit port. Instead of reporting the bind failure, `server/src/index.js:11–13` reads server.address().port when address is null. TypeError at 13:61, exit 1. The surrounding synchronous catch misses asynchronous failure. Handle listen errors before logging success and close resources. Do not stop the existing listener.

### F08 · High · Ambiguous identities and draft wording · source confirmed

Create two deliverymen sharing a display name or customers with identical names and packet requirements. Inspect assignment dropdown/history, absence editor, correction, dashboard and monthly rows. `management/PeoplePages.jsx:46,82,127–130` labels assignment choices and history with display name alone. `operations/RoundFields.jsx:20–32,62` searches by name only and omits customer references. The dashboard and report use IDs as React keys without displaying references (`dashboard/Dashboard.jsx:91`, `operations/ReportsPages.jsx:100`). Distinct IDs are retained internally. No wrong-person write was performed. Show username or stable CUS reference in selection, review and print without expanding phone access. The draft also calls unmarked entries “Delivered” before submission. Clarify provisional status. TC-008, 226–230.

### F09 · Medium · Report loses booth context and derived totals · W plus source

Export the same month in two booths. Server attachment and browser filename use month only (`routes/ownerReports.js:12–15`, `ReportsPages.jsx:84–88`). CSV columns in `services/ownerReportService.js:227–234` omit booth. Files cannot reliably be attributed after download. The CSV computes full and combined ml, while screen summaries at `ReportsPages.jsx:96–100` show days, partial and count, with no equivalent full and combined summary. Print uses locally searched rows with overall metrics for all rows. Local find explicitly leaves CSV unchanged. Agree print scope, show booth and consistent totals, test filtered print and CSV. No evidence of cross-booth SQL leakage. FR-018/023, design UI-12.

### F10 · Medium · Filter continuity and duplicate recovery incomplete · source confirmed

Set directory filters, open a record and return after F01 is fixed. Filters live only in `CustomerPages.jsx:57–78` and the return link at line 189 has no filter state. Re-entering creates defaults. Full return journey currently blocked. Duplicate review at lines 28–54 allows acknowledgement but provides no direct existing-record/reactivation path. Preserve same-booth context, clear on scope change and retest TC-222/224/247. Do not weaken locked-date rejection.

### F11 · Medium · Focused editors omit visible booth context · W plus source

Open owner entry or correction via deep link. Chrome showed date and territory number or round number with no booth label. `App.jsx:30–38` omits the header, `RoundPage.jsx:133–155` and `CorrectionPage.jsx:65–74` keep booth in routing only. Include a read-only scope label during editing. Retain the restriction on switching during writes. TC-313.

### F12 · Low · Handoff UI-01/02 appearance observations

Chrome measured 1 px input border and 3 px focus outline, matching `styles/base.css:5,12`. A second CSS focus outline was not demonstrated. Theme uses a native labeled select and sun for System/Light. Settings draws a circle and radial strokes similar to that sun (`components/ui/Icon.jsx:18`, `ThemeControl.jsx`, `layout/AppHeader.jsx:78`). The Settings target is distinct. Icon resemblance and native select styling are presentation issues. Preserve keyboard focus and three preferences in 6D.3. OS-specific menu appearance was not compared.

## 5. Requirements and regression coverage

Statuses apply only to named assertions. Pass requires execution. Fail identifies at least one failed criterion. Blocked means a dependency prevents the journey. Not run includes incomplete registry scenarios even where related tests passed. B and W evidence is scoped as in §§2–3. The blueprint itself remains unchanged.

| Requirements | Evidence | Result and remaining work |
|---|---|---|
| FR-001,002,005,027,033 · BR-031/033 | B1–2,15–18,41–44, W | Pass tested auth, role, assignment and provisioning service. Interactive provisioning CLI and all expiry redirects Not run. |
| FR-003,004,026 · BR-001/035 | B7,31–34, W | Pass tested operations. Fail ambiguous account choice F08. |
| FR-006,007,016,029,030 · BR-022/034 | B3,19–24, W | Pass service lifecycle and transfer cases. Fail F01, F10. Detail browser actions Blocked. |
| FR-008–014,021,025,031 | B4,25–29, W | Pass saved packet calculations, invalid retained sale block, mismatch, stale writes and locks. Fail F02–04, F08. |
| FR-015,017,024,028 | B8,30,36,38–40, W | Pass sampled history, dashboard, missing and correction rules. Full filter and navigation combinations Not run. |
| FR-018–020,023 · BR-029 | B35–40, W | Pass fixture and mapping. Fail F06, F09. |
| FR-022,032,034 · BR-031–036 | B1–15, H, M, W | Pass sampled isolation, migration, backup and booth flows. Fail F05 and F11. Restore and pending-write switch Not run. E1 found a stale identity write. |
| NFR-003–005,009,010,014,015 | B, H, M, S | Pass selected integrity and rejection tests. Fail F02, F03, F05, F07. E3 covers the service date boundary. Browser midnight, sustained concurrency, retention and full privacy review Not run. |
| NFR-001,002,006–008,011–013,016,017 | C, W, build, lint | Local Chrome smoke only. Fail F01 and F08. Disconnected fresh start, performance targets, full English copy review, assistive technology and browser matrix Not run. |

### Acceptance ledger

The extended audit applies conservative complete-case accounting. See Appendix C for all 327 case IDs. Fail includes a required substep disproved by source or execution. A remaining substep is never assumed successful. A related passing automated test does not confer acceptance on the whole definition.

| Status | Count | Basis |
|---|---:|---|
| Pass | 6 | TC-001, 021, 129, 133, 273 and 276. B1 login, wrong-role denial and forced guard, W role landing, B35 exact mapping, E3 unique constraints and M global CLI. |
| Fail | 13 | TC-145, 167, 173, 210, 224, 226, 227, 229, 230, 247, 271, 282 and 324. Appendix C links each failure to its finding. |
| Blocked | 1 | TC-191 requires the broken customer detail journey. |
| Not run in full | 307 | Includes partial evidence. TC-002 uses legacy role wording. The active literal is lineman. |

For the v0.8.0 additions, B11–15 support TC-303–306 migration/provisioning, B1–8 and H support 307–312 access, W, E1, E5 and F03/F11 cover parts of 313, B31–34 and F08 address 314–315, B19–24, E2/E3 and W address 316–319, B35–40 address 320–321, B34 addresses 322, H addresses retired methods in 323, B1/16–18 support 325. TC-326 visual coverage and TC-327 all-role, all-payload acceptance remain open. Neither 58 test results nor the route probes establish 327 passes.

## 6. Initial remediation outline (superseded by §11)

1. **Restore customer access and prevent silent errors.** Add failing browser tests for F01, F03, F08 and same-booth filter restoration. Fix loading boundaries, identity labels, provisional draft wording and history navigation. Test slow/error/retry, Back and Forward, mobile gestures and writes settling after attempted navigation.
2. **Enforce return review at the server.** Decide persistence model for F02 first. Add two-actor tests for changed packet composition, invalid retained sales, equal totals, stale versions, explicit zero, clearing and correction. Preserve physical snapshots and permitted mismatches. Verify UI behavior against the server. Separate F04 functional protection from the later interaction refinement.
3. **Complete scoped integrity and runtime recovery.** Specify permitted checks, aggregates and sample redaction. Build F05 only after negative fixtures cover A1/A2/B and inactive-booth policy. Keep engine/global maintenance CLI-only. Fix F07 and rehearse startup, backup, restore and rollback on copies.
4. **Complete reports and context.** Resolve F06, F09–11, duplicate recovery and date rollover. Compare both booth exports, exact derived totals, moved-customer history, searched print and correction warnings. Confirm date changes never silently move an open draft.
5. **Re-run acceptance before visual refinement.** Add durable browser coverage with an approved runner, exercise valid and invalid payloads for each Appendix A path and each role, fill remaining TC evidence, repeat baseline suites, build, CLI and browser flows. Keep F12, theme polish and the 60 family/device/appearance combinations in 6D.3. No schema, dependency or UI changes approved by this report.

## 7. Initial limitations and follow-up status

- Decide whether a persisted review version or another invariant should represent return acknowledgement. Decide which shared catalogue dependencies can safely appear in booth integrity and whether inactive booths can request it. Do not project global failures into owner responses.
- Browser midnight staleness is **suspected**. E3 advanced the service clock only. `features/auth/AuthContext.jsx:7–35` refreshes on mount/auth transitions, with no midnight timer. Leave both roles open across Asia/Kolkata midnight, resume from background and check default dates, expired drafts and server denial without losing edits.
- E5 checked the end state of one delayed switch. Late writes remain **unverified**. Delay A1 reads and writes, switch to A2 and back in separate tabs, sign out/change identity and verify no previous state flashes or delayed navigation. Race registration candidate refresh and retry after network loss. Time directory queries at representative scale. `customerService.js:69–112` does per-customer reads, but see E6 for measured costs.
- Test empty/no-assignment, disabled workspace, account expiry in each editor, alternate browser engines, keyboard-only menu recovery, zoom, reduced motion, mobile touch, screen reader feedback and cold offline operation. Chrome emulation is not physical-device evidence. No live network isolation, deployment, external security scan or production database inspection.
- Preserve existing open decisions OD-001,003,009,012,015,016 and review AD defaults in the changelog. Decide report print/search scope and backup restore procedure. Ensure the existing untracked implementation is included when reproducing on another machine. No commits or staging performed.

## Appendix A · HTTP route inventory and observed anonymous results

Generated from blueprint endpoints and route_variants. Requests used literal 1 for path variables, no credentials or body, and the listed method. Of 51 active pairs, 47 returned 401, two login operations returned 400, health returned 200 and integrity returned 404. All three reserved operations returned 404. A guard response proves neither a successful payload nor complete authorization. Authenticated evidence is in §§2–3. API-022–025, 029 and 030 each have two variants.

| ID | Method and path | HTTP |
|---|---|---|
| API-001 | POST /api/auth/owner/login | 400 |
| API-002 | POST /api/auth/logout | 401 |
| API-003 | GET /api/auth/me | 401 |
| API-004 | POST /api/auth/change-password | 401 |
| API-005 | GET /api/lineman/territories | 401 |
| API-006 | GET /api/booths/:boothId/territories | 401 |
| API-007 | POST /api/booths/:boothId/territories | 401 |
| API-008 | PATCH /api/booths/:boothId/territories/:id | 401 |
| API-009 | GET /api/booths/:boothId/linemen | 401 |
| API-010 | POST /api/booths/:boothId/linemen | 401 |
| API-011 | PATCH /api/booths/:boothId/linemen/:id | 401 |
| API-012 | POST /api/booths/:boothId/linemen/:id/reset-password | 401 |
| API-013 | GET /api/booths/:boothId/territory-assignments | 401 |
| API-014 | POST /api/booths/:boothId/territory-assignments | 401 |
| API-015 | PATCH /api/booths/:boothId/territory-assignments/:id | 401 |
| API-016 | GET /api/booths/:boothId/customers | 401 |
| API-017 | POST /api/booths/:boothId/customers | 401 |
| API-018 | PATCH /api/booths/:boothId/customers/:id | 401 |
| API-019 | POST /api/booths/:boothId/customers/:id/deactivate | 401 |
| API-020 | GET /api/booths/:boothId/customers/:id/quantity-history | 401 |
| API-021 | POST /api/booths/:boothId/customers/:id/quantity-history | 401 |
| API-022 | GET /api/booths/:boothId/daily-rounds | 401 |
| API-022 | GET /api/daily-rounds | 401 |
| API-023 | POST /api/booths/:boothId/daily-rounds | 401 |
| API-023 | POST /api/daily-rounds | 401 |
| API-024 | PUT /api/booths/:boothId/daily-rounds/:id | 401 |
| API-024 | PUT /api/daily-rounds/:id | 401 |
| API-025 | POST /api/booths/:boothId/daily-rounds/:id/submit | 401 |
| API-025 | POST /api/daily-rounds/:id/submit | 401 |
| API-026 | POST /api/booths/:boothId/daily-rounds/:id/reopen | 401 |
| API-027 | POST /api/booths/:boothId/daily-rounds/:id/owner-correction | 401 |
| API-028 | GET /api/lineman/rounds | 401 |
| API-029 | GET /api/booths/:boothId/daily-rounds/:id | 401 |
| API-029 | GET /api/daily-rounds/:id | 401 |
| API-030 | GET /api/workspace/return-presets | 401 |
| API-030 | GET /api/return-presets | 401 |
| API-031 | POST /api/workspace/return-presets | 401 |
| API-032 | PATCH /api/workspace/return-presets/:id | 401 |
| API-033 | GET /api/booths/:boothId/reconciliation | 401 |
| API-034 | GET /api/booths/:boothId/reports/absences | 401 |
| API-035 | GET /api/booths/:boothId/reports/absences/export | 401 |
| API-036 | GET /api/booths/:boothId/dashboard | 401 |
| API-037 | GET /api/system/health | 200 |
| API-038 | GET /api/booths/:boothId/integrity | 404 |
| API-039 | POST /api/system/backups | 404 |
| API-040 | GET /api/system/backups | 404 |
| API-041 | GET /api/system/backups/:fileName/download | 404 |
| API-042 | POST /api/booths/:boothId/customers/:id/transfer | 401 |
| API-043 | POST /api/booths/:boothId/customers/:id/reactivate | 401 |
| API-044 | GET /api/booths/:boothId/customers/:id/history | 401 |
| API-045 | POST /api/auth/lineman/login | 400 |
| API-046 | GET /api/workspace/booths | 401 |
| API-047 | POST /api/workspace/booths | 401 |
| API-048 | PATCH /api/workspace/booths/:boothId | 401 |


## 8. New workflow evidence

All executions below used fresh seeds or isolated copies of those seeds. The actual development databases were not used. No new dependency or application test file was installed. The earlier 44 and 14 test results remain baseline evidence. They were not recounted as new tests.

**Method.** From server, ran `node scripts/seed-demo.js` with explicit temporary DB_PATH and BACKUP_DIR. From client, ran `npm run build -- --outDir <temporary>/dist` successfully. Temporary Node ES modules imported the checkout's Express app, connection and service modules. Browser tests used a loopback-only server with an external static wrapper serving this build and falling back to index.html. API routes ran through the original middleware. This tests a same-origin build, not an existing production host. Chrome used a new profile per run and DevTools events. Test setup provisioned synthetic login hashes and required password changes. Session expiry was simulated only on a disposable session record. Browser network controls and an external one-response interruption were the only transport substitutions. No API success responses were fabricated.

Temporary drivers were removed after evidence capture. Reproduction below gives the relevant inputs, branches, timing, observed responses and database facts. Exit 0 means the observation driver completed. Failing assertions and incomplete acceptance cases are recorded separately. No credentials, cookies or customer contact information are required to reproduce these tests.

### E1 · Shared browser and transport recovery · browser.mjs, exit 0

1. Owner A signed in, changed the temporary password, opened A1 Customers and went offline. Searching CUS-0001 produced Retry. Online Retry returned 200, one row. On Add territory, offline Save produced an alert and **zero rows**. After reconnecting, Save returned 201, exactly one territory. This tests failure before the request reached the server.
2. Tab A opened Add booth and typed a unique pending name without saving. Tab B on the same origin signed A out (204), signed in as owner B and completed forced change (204). A's dialog remained. Saving in A returned **201**. Querying booths by the unique pending name returned exactly one row with workspace_id **2**, although the form had been started as owner of workspace 1. See F13.
3. In B's booth 3 Add territory form, set the disposable B session expiry into the past and submit. Response 401, route /owner/login, modal gone, territory count zero. Server rejection worked. The form was lost. A safe policy for interrupted edits must preserve separation between people.

### E2 · Concurrent HTTP writes and historical facts · http.mjs, exit 0

Two independent owner A sessions, assigned A1 deliveryman and owner B used normal sign-in. Pairs were dispatched concurrently with Promise.all to one server. This tests simultaneous requests to the current synchronous SQLite implementation. It does not measure multiple server processes or lock contention.

| Action on 14 December | Result checked against SQLite or API |
|---|---|
| Submit identical registrations in two sessions to territory 1, preset 6 × 2 | 201 and 201, IDs 21 and 22. Same names are permitted. This alone is not proof of a duplicate action. |
| Both load 21. First edits name, second sends old name plus new phone | Both 200. SQLite retained the new phone and restored the old name. F15. A2 and foreign workspace history reads returned 404. |
| Owner and assigned deliveryman create same date/territory | 201 and 409 CONFLICT_DUPLICATE. Exactly one round. Allocation 10,825 ml includes both newly registered requirements. |
| Both PUT the same full absence at v1 | 200 and 409 VERSION_CONFLICT. Version 2, 1,000 ml absent, expected 1,000, actual null. |
| Sell an unrelated 500 ml preset with equal volume | 422. Parent remained v2 with zero extra and untouched totals. |
| Sell one eligible 500 ml packet and record three 165 ml returns | 200, v3. 1,000 − 500 = 500 ml expected, 495 actual, −5 difference. This confirms product-level bounds and independent actuals. |
| Both confirm v3 | One 200 and one 409 ROUND_STATE_INVALID. One submitted v4 row, same values. December report showed one complete day for 21. |
| Two owners' sessions reopen v4, then both correct v5 | Each pair gave 200 and 409 VERSION_CONFLICT. Reopened report count fell to zero. Corrected v6 submitted had one partial entry for 500 ml, no extra, 500 expected and actual, difference zero. |
| Transfer 21 to A2 territory 4 from 15 December | 200. Source/destination roster counts [1,0] on 14th, [0,1] on 15th. SQL history ended on 14th and reopened on 15th. Original v6 facts unchanged. All 25 global checks clean. |

### E3 · Effective dates, report recovery and constraints · boundary.mjs and services.mjs, exit 0

- Advanced the injected business clock to 15 December on E2's copy. A1 detail returned NOT_FOUND, A2 current territory was 4. December A1 history still showed 0 full days and 500 partial ml. A2 report had no absence for 21. Ended service on 15th, eligible through that day. Inactive search returned one on 16th. Scheduled 17th restart, still inactive on 16th. Repeat rejected as CUSTOMER_ALREADY_ACTIVE. On 17th one active row. SQLite periods were 14–15 and 17–open. All checks clean.
- In a rollback-only test changed one November submitted aggregate by 1 ml. With date 6 December and November reference, dashboard allocation went from 14,825 to a whole-call REPORT_INCONSISTENT failure. Daily reconciliation still returned three entries. Rollback restored 14,825. F19.
- On another seed, invalid 2026-02-29 was rejected. A future 16 December registration had null current territory and inactive status on 14th. A 13 December registration in a period with no affected locked round was accepted. No blanket backdate prohibition inferred. A single-element array as a service territory selector was coerced to 1. No HTTP scope escape demonstrated.
- Created a 14 December draft. A version-only save changed v1 to v2 without edits. Advanced clock to 15th. Late save rejected DATE_NOT_ALLOWED. canEdit, canSubmit, canReopen and canCorrect were all false. Daily reconciliation still called it draft. Both territory deactivation and confirmed deliveryman deactivation failed with TERRITORY_HAS_OPEN_ROUND. SQLite showed draft v2, return_entered 0. F17.
- With foreign keys enabled, moving a round to another booth hit SQLITE_CONSTRAINT_TRIGGER. Setting a foreign workspace submitter and removing referenced roster rows hit SQLITE_CONSTRAINT_FOREIGNKEY. Three separate attempted second open rows for customer quantity, deliveryman assignment and territory assignment hit the corresponding UNIQUE constraints (TC-129).
- A direct synthetic packet name change was possible outside the app and flagged by IC-16/19. Changing a membership start produced IC-12/16. Each deliberate inconsistency was rolled back and all checks subsequently passed. This tests detection of out-of-band damage. It does not prove an application path can corrupt snapshots.

### E4 · Deliveryman workflow with interrupted saving · round.mjs, exit 0

Used a copy of the E3 draft, so Start was correctly absent. Signed in as the assigned deliveryman and opened the existing draft from Home. Marked Full. After blur and 1.6 s the page was dirty and persisted v2 still showed zero absent. Went offline and pressed Save and continue. “Failed to fetch”, still v2. Reconnected and saved the retained input, v3 with 500 ml absent. Entered one eligible sale, blurred its number field and waited 1.8 s. SQLite still showed v3 and zero sold. Explicit save produced v4 with 500 sold, expected 0 and actual null. Explicit zero, review and confirmed submission yielded v6 submitted with 500 absent, 500 sold and both returns zero. History → View round opened the correct submitted review. No extra sale or absence was created during retry. Two identical assignment GETs occurred at home.

### E5 · Lost acknowledgement and delayed switch · retry.mjs and verify.mjs, both exit 0

On two separate clean databases fill a unique new A1 customer, today, territory 1 and one 500 ml packet. In the external test server interrupt the first successful registration response after commit and before delivery to the browser. Leave subsequent responses untouched.

- First run observed two customer IDs with timestamps 8 ms apart before any manual second attempt. In the independent confirmation run, count was zero initially. A single Save click produced one DevTools POST event, two incoming POST receipts, the interrupted 201 and a delivered 201. After 1.75 s SQLite held **two customers, two quantity histories and 1,000 ml**. The UI announced success with no error. No global integrity check failed. The exact replaying transport layer was not independently isolated. F14 rests on the two receipts and resulting rows.
- Clearing the desktop eligibility date left an empty required field, 17 customers and “Dated view” instead of management actions in both runs. F21. With simulated 350 ms latency a pending A1 search followed by selection of A2 reached /owner/booths/2/dashboard with coverage present and the A1 search text absent after 1.7 s. No final stale result observed. This did not sample every frame or prove pending-write safety.

### E6 · Query cost and scaling · services.mjs

Added 500 synthetic customers in one disposable setup transaction. Counted db.prepare calls per invocation with a temporary wrapper, then timed five calls in the same process. Times include the wrapper, use rounded milliseconds and exclude HTTP, JSON serialization and DOM work. Prepare counts are not distinct SQL texts or necessarily statement execution counts.

| Operation | Result size | Prepares | Five elapsed times, ms |
|---|---:|---:|---|
| Directory before expansion | 18 | 73 | 7, 4, 4, 5, 4 |
| Directory after expansion | 518 | 2,073 | 110, 178, 99, 101, 99 |
| Exact reference | 1 | 5 | 3, 2, 2, 2, 2 |
| Dashboard | 3 territories | 1,565 | 68, 65, 66, 61, 65 |
| Unsaved round preview | 505 customers | 1,521 | 72, 72, 59, 63, 56 |
| December absence report | 4 groups | 5 | 7, 7, 6, 6, 6 |

No observed service call exceeded the one-second target. NFR-008 remains open for years of history, tens of territories, concurrent users, rendering and cold lab hardware. The measured linear SQL preparation cost is already material on the shared Node event loop.

## 9. Stitch interaction traceability

Used `docs/dairytrack/STITCH_PROTOTYPE.txt` directly. Its checksum differs from the secondary frozen export. Split on UI document headers, parsed the 28 HTML documents without running external scripts and inspected control text, forms, menus, row actions and relevant handlers. The index below gives source start lines and static element counts. The selector union was button, a, input, textarea, select, summary, role button/menuitem and elements with onclick. Counts include repeated controls and hidden templates. Script-generated items are represented by their business actions below. The 895 matches are not 895 distinct behaviors or executed tests. UI-14 is new in v0.8.0.

**Matrix key.** Left column lists functional equivalents found in source. The right column lists gaps, alternate paths or superseded behavior. Both desktop and mobile apply unless distinguished. See §3 for actual click coverage, §§4/10 for severity and Appendix A for HTTP results. Source presence does not establish browser success. Preview data, fake success, simulation switches, CDN assets, static HTML destinations and prototype-only QA controls are excluded. A different control is acceptable only when the underlying task and safeguards are preserved.

| UI | Desktop line / count | Mobile line / count | Blueprint FR | Blueprint API |
|---|---:|---:|---|---|
| 01A | 8220 / 13 | 56565 / 13 | 001, 002, 027, 032, 034 | 001, 045, 003, 004, 002, 046 |
| 01B | 1 / 13 | 46815 / 13 | 001, 002, 027, 032, 034 | 001, 045, 003, 004, 002, 046 |
| 02 | 1675 / 23 | 3780 / 29 | 024, 017 | 036, 034 |
| 03 | 5899 / 32 | 58240 / 38 | 003 | 006, 007, 008 |
| 04 | 9896 / 46 | 12505 / 55 | 004, 027 | 009, 010, 011, 012, 013, 014, 015, 006 |
| 05 | 15238 / 56 | 48490 / 59 | 006, 016, 029, 030 | 016, 017, 018, 019, 006, 042, 043, 030, 046 |
| 06 | 18178 / 46 | 20797 / 49 | 007, 030, 006, 016 | 020, 021, 044, 043, 016, 018, 019, 006, 030 |
| 07 | 23367 / 22 | 26280 / 21 | 005, 008, 028 | 005, 023, 028 |
| 08 | 29132 / 31 | 32347 / 31 | 008, 009, 010, 011, 012, 021, 025 | 022, 023, 024, 030 |
| 09 | 35143 / 22 | 51046 / 21 | 014, 013 | 022, 025, 029 |
| 10 | 37749 / 26 | 40654 / 37 | 013, 015, 017 | 033, 029, 026, 022, 023 |
| 11 | 43546 / 29 | 53601 / 27 | 015 | 029, 027, 030, 026 |
| 12 | 60524 / 22 | 63191 / 31 | 018, 019, 020, 023 | 034, 035 |
| 13 | 65787 / 42 | 68582 / 48 | 026, 022, 027 | 004, 030, 031, 032, 038 |
| 14 | — | — | 001, 032, 034 | 046, 047, 048, 003 |

| Interaction group | Implemented path and equivalent actions | Missing, partial or superseded behavior |
|---|---|---|
| Shared owner shell | AppHeader brand, six desktop destinations, three mobile links plus More → management/settings/booths, profile, password, sign out, theme, booth selection. Modal close, Escape and Cancel when allowed. | Focused 08/09/11 omit account and appearance actions and context. Close can discard form state. Dismissible notices and mobile action groups vary. F03/11/12/23. |
| 01A owner | LoginPage username, reveal, password, sign in, portal switch, recovery guidance, forced current/new/repeat with separate reveals, update or logout. | Admin mock maps to owner. No public administrator account. Throttle notice has no wait duration. F23. |
| 01B deliveryman | Same fields and forced flow with API-045, no manual tenant choice. Home and assignment retrieved after authentication. | No automatic reauthentication or unsafe restoration of a different user's work. Expired editor state is discarded. F13/23. |
| 02 dashboard | Dashboard date, month, territory, reset, mobile draft Apply/Reset, attention links, reconciliation, table All/Attention/Submitted, disclosures, monthly link, Retry. | No refresh retaining filters, direct empty-state Manage territories or individual customer link. Main reconciliation link drops territory. Monthly errors remove daily results. F08/19/22. |
| 03 territory | PeoplePages search, active/inactive/all, add/rename, deactivate/reactivate, cancel/confirm, retry. | No direct Assign deliveryman handoff, dedicated clear-search or dismiss status. Assignment exists on 04. F17/22/23. |
| 04 staff | Account search/status, add/edit, immutable username, temporary password and repeat, reset, activate/deactivate confirmation, assign/reassign, by-person history and inclusive from/to correction. | End assignment requires editing dates. Missing temporary password reveal, clear button, reliable same-name discrimination. Inactive action blocked by overdue draft. F08/17/22. |
| 05 directory | CustomerPages live search, status, territory, eligibility, reset, mobile draft/apply/reset/close. Stable CUS labels and packet summary. | No sort by name both directions, daily quantity both directions or newest service start. No per-search clear, split collapse or direct lifecycle actions. Management link fails. F01/10/21/22. |
| 05 registration | Name, optional phone, territory, first date, preset count fields, calculated total, duplicate review, distinct-person confirmation, submit/cancel. Counts replace adding/removing individual preset lines. | No direct existing-customer or reactivation link. No reliable outcome recovery for replayed registration. No selected-line collapse. F10/14. |
| 06 history | Directory link, service periods, quantity timeline, edit name/phone, effective packet change, current/scheduled membership, destination booth, territory, date, confirmation, service end/restart. | All record actions blocked by F01. Absent initial quantity would show generic empty history. No dedicated mobile quantity/service switch. Territory timeline intentionally removed by BR-034. |
| 07 home/history | Home/Round/Return/History, account, assignment, allocation, roster expansion, open existing or preview, recent, all history, from/to immediate filter, details and review. | No today reload on success, quick 31-day reset, state-specific Start/Resume/View label or full customer packet detail at home. No dedicated history detail close, use Back. Duplicate assignment reads. F08/20/22/25. |
| 08 absence | Home/reconciliation link, preview, Start, four step links, name search, Full/Partial/Edit/Clear, count fields, back/save and continue. | Reference search, All/Absent counts, clear-filter shortcut, discard individual edit, preview balance, field-blur save and specific retry state missing. F03/08/16/22. |
| 08 extra | Available-product counts, note, retained invalid sale notice, explicit save. | No No extra sale, Sold all, Undo, note reveal or running provisional summary. Entering counts manually works. F22. |
| 08 return | Independent active packet fields, saved inactive lines, expected volume, checkbox, save, step links. | No product search/selection, live line totals, explicit zero action, Keep lines/Confirm zero or persistent recheck. F02/04/16/22. |
| 09 review/submitted | Saved totals and packet disclosures, issues, step links while editable, reload, submit and confirmation dialog, cancel, locked summary, home or reconciliation. | No direct fix links, dedicated per-section edit links, submitted History shortcut, consistent actor identity or direction text. Stepper provides alternate edit access. F08/20/22. |
| 10 reconciliation | Day/range, territory, status, refresh, mobile sheet, enter/continue/view, detail and reopen confirmation in 11. | Missing previous/next day, reset, mobile Attention/Matched shortcuts, empty-state management link and complete actor labels. Missing status in a range is misleading because ranges only contain saved rounds. F06/20/22. |
| 11 correction | Reopen, original roster Full/Partial/Clear, extra, return, note, before/after, review, confirm/resubmit even unchanged, cancel, reload or return. Legacy restricts edits. | No Absent/All/Unmarked filter, add missed shortcut, reference search, Go to field, clear-zero safeguard or distinct unchanged confirmation. Browser history risk. F03/04/08/22. |
| 12 report | Period mode, month, territory, numeric customer, find, affected dates, coverage warning, retry, refresh, print and CSV. Mobile Apply/Cancel and native month select. | No direct CUS lookup, clear-all/reset, period list showing both bounds before selection, or equivalent mobile report actions menu. Inactive options, printed scope and totals incomplete. F06/08/09/22. |
| 13 account/catalogue | Booth settings links to workspace catalogue and account. Preset add/edit, size/order, activation, deactivation, retirement, confirmations. Password reveal/current/new/repeat/update. | No All/Active/Inactive/Retired catalogue filters or booth integrity panel. No owner backup/list/download/restore by design. Global checks remain administrator-only. F05/22. |
| 14 workspace | WorkspacePage empty/add/rename/open, status, select/manage, resolver and modal cancel. | No prototype equivalent. Test stale identity and interrupted creation first. An inactive-only list still offers Add booth, but first-booth guidance tests total length. F13/23. |

**API wiring differences.** UI-02 receives monthly data nested in 036, without a separately recoverable 034 request. UI-05 routes updates and moves through UI-06, which also uses 042 and 046. UI-07 reads 022 on Home and starts via 023 in UI-08. Review uses 022 by territory/date on reload. UI-10 delegates specific round detail and reopen to 11. UI-13 has no 038 call. The shared authentication and booth guards add 003/046 outside individual page lists. These differences explain why endpoint presence alone does not establish an end-to-end path.

## 10. Extended findings and engineering quality

Confidence is high for observed effects and explicit source omissions. A proposed safeguard is an engineering recommendation unless an active clause requires it. These findings supplement F01–12. The prototype gap register in §9 is part of F22 and F23. Alternate paths with equivalent behavior do not count as missing functions. Severity reflects business impact rather than visual fidelity.

### F13 · Critical · Defect · Stale identity can direct a write to another business

**E1, BR-031/032, NFR-004/010/015, design §2.** Follow E1 with a pending Add booth form. The expected outcome is that a change of signed-in actor invalidates the old form before any save. Instead A's proposed data was stored under B. This is a shared-browser identity mix-up. The server authorized the current B session. There is no evidence of a standalone A session obtaining B permissions.

`features/auth/AuthContext.jsx:6–41` owns per-tab identity without inter-tab invalidation. `features/workspace/WorkspacePage.jsx:21–35` posts a name to an identity-relative URL. `lib/api.js:10–25` uses the browser's current cookie. `routes/workspace.js:15–22` correctly derives scope from it but has no stale-session precondition. Other workspace-relative forms and visible stale data need tests. Do not infer that each has already reproduced this failure.

**Regression and fix direction.** Invalidate private state on logout, rotation, role or identity change across tabs. Revalidate on focus/resume and reject stale responses. Require a server-checked session generation or equivalent precondition on authenticated mutations, distinct from authorization. Never let a posted workspace ID choose authority. Test blocked old forms for booth, catalogue, password and both roles, including cookies changed between a preflight and save. Assert no rows under either account for rejected work. Preserve independent booth choices for tabs sharing a valid identity.

### F14 · High · Defect · One interrupted create produces two valid subscriptions

**E2/E5, TC-224.** Replay after the first commit led to two identities and twice the intended allocation. In `management/CustomerPages.jsx:25–41` duplicate review precedes the POST. `ManagementUI.jsx:21–42` suppresses overlapping React callbacks. Neither covers a replay after dispatch. `routes/customers.js:18–20` and `services/customerService.js:170–196` commit each accepted create independently. Integrity checks correctly accept legitimate same-name customers. No evidence of an explicit JavaScript retry loop.

**Regression and fix direction.** Give one intended creation a stable operation identifier, record its outcome atomically, bind to authenticated principal and scope, reject reuse with different data and make a new intentional creation distinct. Reconcile unknown outcomes before allowing retry. Verify exactly one customer, membership, service period, quantity history and packet set after response loss or double activation. Verify two deliberately distinct people are still allowed. Review retention and migration first.

### F15 · High · Defect · Customer contact edits can silently overwrite newer facts

**E2, NFR-015.** Two editors load the same record. A name change followed by a phone change carrying the old name undid the first save. The edit form sends both fields (`CustomerPages.jsx:210–212`). `customerService.js:198–208` updates by identity without checking the version read. Transactions make each write atomic but do not check stale intent. Browser UI-06 is blocked, so this was a real HTTP workflow, not a successful UI edit. Review booth, assignment, account and catalogue forms for the same pattern. Add explicit stale-change rejection, changed-field payloads and a reload/compare path. Test both identical-field and disjoint edits, no partial changes and no silent reapplication.

### F16 · High · Mandatory missing function · Round changes do not autosave on blur

**E4, API-024 note, UI-08 states, TC-167.** A valid sale count remained local after blur. `RoundPage.jsx:61–104,114–125` uses dirty state and an explicit Save and continue handler. `RoundFields.jsx:7–14` has no blur commit. A disconnected save displayed a raw fetch error. The manual retry was successful. A worker switching tasks before pressing Save can lose entries. Serialize valid section saves per version, surface pending/unsaved/retry, retain edits after network failures, and reconcile ambiguous responses before replay. Never silently confirm a zero return or auto-submit. Test rapid blur, new edits during saves, late answers, stale versions, interruption, history, midnight and reload.

### F17 · High · Business-rule conflict · An overdue draft can prevent staff deactivation indefinitely

**E3, BR-021, OD-015, API-008/011.** A past draft cannot be completed, reopened or corrected. `services/masterDataService.js:44,53–55` rejects deactivation for any draft or reopened round regardless of date. `dailyRoundService.js:179–186,239–245` correctly denies late edits. Session revocation in the deactivation transaction is never reached. This can block offboarding and territory retirement. This is a lifecycle dead end, not approval to relax either safeguard. Decide how to separate immediate account access suspension from operational closure and distinguish overdue records. Preserve non-submission, the original roster and report exclusion. Test day change, confirmed deactivation, disabled login, existing sessions, assignment continuity and no historical rewrite.

### F18 · Medium · Defect · Scheduled reactivation presents the opposite action

**E3 plus source, TC-246.** A restart scheduled for tomorrow yields inactive today with an open future period. `CustomerPages.jsx:174–176,199–201` treats any period with no end as open now, offers Deactivate and omits the scheduled-start explanation. `customerService.js:266–276` rejects deactivation before that start. The backend rejection is appropriate. UI reproduction awaits F01. Distinguish scheduled, currently eligible, scheduled end and inactive by business date. Do not invent a cancellation API. Test the day before, on and after each boundary.

### F19 · Medium · Defect · Monthly inconsistency removes valid daily dashboard figures

**E3, FR-024, TC-282.** `services/ownerReportService.js:177–215` calls absenceReport synchronously inside dashboard. One invalid monthly result fails the entire operation. `dashboard/Dashboard.jsx:97–117` only consumes that combined response. Daily reporting is then unavailable despite intact daily records. Keep failure visible and isolate monthly retrieval or explicitly represent partial failure without changing required fields silently. Verify that no fabricated zero, all-clear, wrong month or other booth appears during failure or retry.

### F20 · Medium · Mandatory missing function · Responsibility and submission identity are incomplete

**Source, BR-025, UI-09/10.** Compare an owner submission and a normal deliveryman submission on desktop and mobile. `ownerReportService.js:13–21` supplies assigned and submitter names. `operations/ReportsPages.jsx:56–57` desktop adds only an owner indicator and mobile omits it. `RoundFields.jsx:57–64` does not show separate named responsibility and actual submitter. Stored actor IDs are distinct (`dailyRoundService.js:23–47`). This impairs discrepancy investigation. Display authorized identities consistently and verify that correction preserves original submission attribution without exposing extra account data.

### F21 · Medium · Defect · Blank eligibility date has conflicting meanings

**E5, UI-05.** Clear the required desktop date. `CustomerPages.jsx:78–100` uses the business date for the request and summary but compares the raw empty string for the action. Current customers appear under a dated-view restriction. This is a narrower reproduction than a general filter outage. Normalize one effective date for validation, request, summary and action availability, or stop querying while invalid. Compare desktop, mobile, reset, historical membership and current management.

### F22 · Medium · Mandatory gaps · Operational shortcuts and filter coverage

**Source, §9.** High-frequency gaps include missing customer sort, CUS search and absence subsets, correction targeting, product search, running totals, sale shortcuts with undo, refresh retaining scope, recovery links and status filters. Missing quick actions increase repeated typing and the chance of choosing the wrong person. Treat the identity and return safeguards under F02/04/08 separately. Test each listed control against the resulting request, selected IDs, active scope and cancellation. Reuse existing actions where they fully implement the business operation. A mandatory functional equivalent does not require cloning the mock's DOM.

### F23 · Medium · Necessary reliability improvements · Recovery and draft ownership

**Source and E1/E4.** `components/ui/Modal.jsx:10–14` closes non-forced forms on Escape or Close without a dirty check. `ManagementUI.jsx:21–49` blocks closing while busy but has no unsaved-value policy. `AuthContext.jsx:24–27` removes the editor on 401. `services/authService.js:10` gives a generic throttle message without wait timing. Common states in `components/ui/States.jsx` show a banner or Retry and cannot focus a rejected field. Explicit sign-out must still clear private data. Add safe same-identity recovery, discard confirmation, actionable network/version guidance, initial-history integrity handling, distinct empty versus no-match copy and appropriate retry timing. Never persist credentials or unprotected customer drafts in shared storage. Test keyboard and touch dismissal, interrupted lookup, 401/403/409/422/429, invalid responses and recovery under another identity.

### F24 · Medium · Architecture · Contract and test drift

**Source, TC-173/210.** `routes/workspace.js:10–30` performs SQL and business decisions directly. Customer, master, catalogue and round services also embed SQL. Dense single-line transactions obscure validation order. `services/accessPolicy.js:31` historicalRound and `middleware/auth.js:13` requireTerritoryAccess are exercised by tests but no corresponding production route references were found. Daily round authorization actually uses `dailyRoundService.js:91–105`. A passing test of a probe route cannot prove coverage of real endpoints. `client/src/App.css` has no import in the active source. Confirm ownership before removal. Client period mapping and packet calculations duplicate server logic. Share contract vectors and invariants, not client authority. Extract scoped queries incrementally alongside fixes, keep transactions explicit, and maintain test coverage through mounted routes. Avoid a stack rewrite.

### F25 · Medium · Necessary efficiency improvement · Repeated per-row work

**E4/E6.** `customerService.js:69–112` fetches a directory then builds each view with individual membership, quantity, period and packet reads. `dailyRoundService.js:112–136` and `draftRosterService.js:11–23` repeat per-customer work. `dailyRoundService.js:295–307` searches snapshots for every customer. `AppHeader.jsx:93–97` and `LinemanPage.jsx:27–32` independently fetch the assignment. Registration loads the full dated directory to review duplicates. Batch scoped rows, index in memory by ID, reuse a single live assignment result and limit duplicate-review payloads to authorized necessary fields. Add a query-budget test and timing distribution on larger data before adding indexes. Verify identical roster order, aggregate values, no wider access and no stale cache after switching.

### F26 · Low · Necessary contract hardening · Input types and no-op saves

**E3.** `utils/authValidation.js:positiveId` coerces through String and Number. A one-item array was accepted by a service read. This is not a demonstrated tenant bypass. `dailyRoundService.js:280–293` accepts a version-only PUT and increments row_version. A needless conflict can disrupt active work. Require explicit primitive IDs appropriate to each transport. Decide whether to reject or ignore unchanged saves under the current API. Preserve the intentional ability to confirm an unchanged reopened round. Add service and HTTP tests for arrays, booleans, repeated query keys, unsafe integers and supported numeric strings.

## 11. Consolidated remediation and regression plan for approval

**Approval requested for sequencing only.** No implementation, new package, schema, revised business rule or deployment is authorized by this audit. F13 is critical because an action crosses an operator's intended business boundary in ordinary shared-browser use. High findings threaten recorded facts, continuity or access. Medium findings block specified controls or introduce material operating risk. Low findings affect maintainability or clarity with bounded direct impact. Priority is the proposed order of work.

### Delivery sequence and exit checks

| Order | Scope and dependencies | Required regression evidence before closing |
|---|---|---|
| 1 · P0 | F13 session isolation. Agree server precondition first. Cover every authenticated mutation and per-tab identity transition. | E1 with A→B, same account rotation, role changes, expiry, stale reads, delayed writes, A1/A2 independent URLs. Old form rejected and no foreign row or private stale view. |
| 2 · P0 | F14 creation replay. Specify operation lifetime, atomic result lookup and changed-payload conflicts. Keep duplicate advisory. | E5 interrupt before commit and after commit, simultaneous identical requests, refresh, double click, retry, legitimate twins, reused operation under another tenant. Verify all dependent row counts and allocation. |
| 3 · P0 | F02 return review and F04 functional clear safeguard. Establish durable acknowledgement semantics. | Two roles and two browsers, same total but different packet mix, edited absence or sale, refreshed roster, retained invalid sale, explicit zero, stale version, ordinary mismatch, corrected history. No silent acceptance or erased counts. |
| 4 · P1 | F01, F08, F10, F15, F18, F21. Restore customer access, stable identities, dated state and safe competing edits. | Delay/fail each history independently, retry and reload, empty first history, edit then Back, positive inactive match, future activation, same-name staff and customers, two conflicting master edits, movement across A1/A2 with past report. |
| 5 · P1 | F03, F16, F17, F23. Draft reliability, serialized saves, overdue visibility and agreed offboarding procedure. | E3/E4 plus manual mobile navigation, interrupted save after commit, focus changes, stale responses, double submit, midnight resume, expired session, conflicting editor, old draft and no late entry. Check final version and original actors in SQLite. |
| 6 · P1 | F05 scoped integrity, F06/F09/F19/F20 reports and attribution, F11 context. Keep global maintenance and privileged samples separate. | Clean and deliberately failing A1/A2/B copies. Compare authorized per-check samples and global CLI. Export same month in two booths, print with search and warnings, retry monthly failure independently, reconcile moved/reopened and owner-entered rounds. |
| 7 · P2 | F07, F22–F26. Close remaining functional matrix gaps, strengthen startup, align validation and reduce measured SQL work. | Run occupied-port and clean-start tests, restore rehearsal in an empty location, route contract checks, larger-data timings, request-count assertions and direct navigation for all screen families. Repeat security and ledger cases on the final implementation. |
| 8 · Later visual phase | F12 and visual parts of F04/22/23. Preserve focus visibility, shortcuts, reduced motion and both themes. | Separate 60-combination minimum plus dialogs, subviews, zoom, assistive technology and real phone interaction after functional gates. |

### Test quality and remaining risks

- The baseline tests are valuable for transactions, packet validation, locks and service scoping. Fresh single-test databases and fixed clocks cannot show a shared browser replacing its identity or interrupted acknowledgement. Utility tests do not mount React. A successful build cannot detect eager child evaluation, stale links or native history behavior.
- Keep deterministic service tests for domain arithmetic, use real mounted Express routes and independent sessions for integration, and add durable browser regressions for E1/E4/E5. Each should fail on the current defect before a fix. Assert database parent, child, actor, workspace, booth and version after success and failure. Report network receipts separately from click counts.
- Existing guard probes and negative empty-body requests cannot certify mutation safety. Cover authorized success and well-formed mismatched parent/child IDs, independent A/B roles, revoked sessions and interrupted responses per callable method. Do not expose session values in traces. Test both same-user multi-booth and different-user same-browser behavior.
- Evidence supports the exercised arithmetic. No new scalar calculation error was established. The more serious allocation risk is duplicated valid inputs. Include zero allocation and unknowns, historical retired presets, large permitted counts, rounding-free ml, 16th boundaries, leap years and mixed date ranges in regression.
- Not exercised end-to-end in this extension: every browser/device combination, every generated menu branch, long idle sleep through real midnight, multi-process WAL contention, OS-level offline lab installation, physical print, restore disaster recovery, large multi-year data and every acceptance fixture. The temporary browser driver used programmatic DOM events. It cannot establish pointer hit areas, accessibility or visual parity. A complete trace index is not a claim of complete test execution.

### Decisions requiring approval

1. Approve session-generation enforcement and the compatibility path for existing local clients. Reject stale work at the server even if tab notification is missed. Preserve the existing no-scope-override policy.
2. Approve a design review before any persistence change for replay protection, return acknowledgement or master-data revisions. Include migration, backup, rollback and data retention. Do not make customer names or phones unique.
3. Resolve the overdue draft versus access-revocation conflict in F17. Recommended direction is immediate account suspension independent of the historical operational record. Do not complete, delete or fabricate an overdue submission.
4. Confirm how scoped integrity treats shared catalogue dependencies and inactive booths, how print/find filters relate to CSV and how daily versus monthly partial errors are represented. Never reveal other-booth identifiers or counts.
5. Approve a maintained browser test approach. Existing local Chrome plus Node worked without installations. Any new development dependency would need separate approval. Keep test databases isolated and cleanup explicit.

**Classification boundary.** Mandatory omissions are the unsuperseded control gaps in §9 and F05/08/09/11/16/20/22. Defects are the observed or source-demonstrable departures described in §§4 and 10. Necessary engineering changes include session consistency, replay protection, conflict handling, performance and contract checks. Visual refinements are deferred. Optional conveniences such as persistent personal filter preferences are out of scope and have no acceptance weight. No billing, cloud migration, new authentication roles or unrelated features are proposed.

## Appendix B · Requirement and test index

FR and NFR rows map direct registry links. BR rows reverse the FR references and show associated screens and endpoints via those FRs. Asterisked BR associations are reviewer mappings where no FR explicitly cites the rule. The TC column always shows direct test tags only. Numeric columns omit their fixed prefixes. A dash means no direct link in that registry. Use the screen matrix and §5 for indirect coverage. TC links identify candidate tests, not passes. The API list includes retired references where present in blueprint metadata. Appendix A governs callability.

| Requirement | BR for FR rows, FR for BR rows | Screens | APIs | Direct TC IDs |
|---|---|---|---|---|
| FR-001 Owner authentication | 031, 033 | 01, 14 | 001, 002, 003 | 001, 036, 037, 039, 273, 307 |
| FR-002 Deliveryman authentication | 031, 033 | 01 | 002, 003, 045 | 002, 038, 040, 049, 274, 277, 308 |
| FR-003 Territory management | 001, 032 | 03 | 006, 007, 008 | 050, 051, 176, 314 |
| FR-004 Deliveryman management and assignment | 001, 002, 028, 032, 033 | 04 | 009, 010, 011, 013, 014, 015 | 044, 052, 053, 054, 055, 176, 206, 207, 225, 226, 315 |
| FR-005 Territory authorization | 002, 033 | 07 | 005 | 003, 042, 079, 172, 208 |
| FR-006 Customer management | 001, 003, 032, 034 | 05, 06 | 016, 017, 018 | 004, 056, 057, 063, 066, 176, 221, 222, 223, 224, 247, 248, 251, 316 |
| FR-007 Effective-dated customer quantity change | 003, 017, 034, 035 | 06 | 017, 020, 021 | 005, 058, 059, 060, 061, 170, 241, 242, 243, 247, 250, 252, 270 |
| FR-008 Daily territory round | 002, 004, 005, 021, 032 | 07, 08 | 005, 022, 023 | 026, 067, 068, 069, 177, 180, 255 |
| FR-009 Absence-only undelivered quantity entry | 006, 007 | 08 | 024 | 006, 007, 008, 064, 073, 074, 081, 083, 186, 227, 253, 256 |
| FR-010 Aggregate extra-milk sale quantity | 008 | 08 | 024 | 010, 011, 084, 085, 086, 257, 258 |
| FR-011 Expected return calculation | 012 | 08 | — | 012, 087 |
| FR-012 Actual return submission | 009, 011, 026, 030, 035 | 08 | 024, 030 | 033, 088, 089, 098, 194, 202, 204, 271 |
| FR-013 Return reconciliation | 012, 032 | 09, 10 | 025, 033 | 013, 014, 015, 090, 091, 092, 093, 099, 259 |
| FR-014 Daily submission and lock | 014, 021, 024, 025 | 09 | 025, 027, 029 | 016, 075, 076, 077, 078, 178, 193, 195, 267 |
| FR-015 Owner reopen, review and correction | 014, 015, 032 | 10, 11 | 026, 027 | 017, 101, 102, 103, 104, 105, 106, 169, 179, 228, 260, 261, 263, 265, 269, 272 |
| FR-016 Customer deactivation preserving history | 016 | 05, 06 | 019, 043 | 018, 062, 065, 244, 248 |
| FR-017 Missing submission distinction | 007 | 02, 10 | 022, 033, 036 | 019, 070, 082, 110, 166 |
| FR-018 Monthly absence report | 019, 020, 032, 034 | 12 | 034 | 020, 031, 108, 114, 115, 171, 182, 229, 278, 279, 320 |
| FR-019 Collection-period mapping | 018, 019 | 12 | 034 | 021, 022, 107, 109, 111, 112, 113 |
| FR-020 Monthly report filtering | 019, 032 | 12 | 034 | 023, 124 |
| FR-021 Quantity integrity validation | 006, 008 | 08 | 024 | 009, 027, 094, 165, 254, 266 |
| FR-022 Local persistence and backup | 036 | 13 | 037, 038, 039, 040, 041 | 024, 133, 142, 143, 145, 212, 264, 323, 324 |
| FR-023 Report print/export | 020, 032, 036 | 12 | 035 | 123, 280 |
| FR-024 Owner operational dashboard | 013, 032 | 02 | 036 | 032, 117, 118, 119, 120, 122, 199, 230, 281, 282, 321 |
| FR-025 Product-wise returned milk breakdown | 011, 012 | 08 | 024 | 034, 035 |
| FR-026 Owner-managed scalable return product/pack catalogue | 011, 026, 030, 035 | 13 | 030, 031, 032 | 095, 096, 097, 201, 213, 214, 215, 216, 262, 322 |
| FR-027 Account and password management | 033 | 01, 04, 13 | 004, 010, 012 | 045, 046, 276 |
| FR-028 Deliveryman read-only round history | 014 | 07 | 022, 028, 029 | 080 |
| FR-029 Customer territory transfer | 022, 017, 034 | 05 | 042, 044 | 181, 182, 183, 184, 185, 245, 248, 317, 318, 319 |
| FR-030 Customer reactivation | 023, 016, 034 | 05, 06 | 043, 044 | 065, 185, 188, 189, 190, 191, 246, 248, 250 |
| FR-031 Owner-submitted round for an absent deliveryman | 025, 021 | — | — | 195, 196, 197, 198, 199, 200 |
| FR-032 Workspace booth management | 031, 032, 033 | 01, 14 | 046, 047, 048 | 312, 313 |
| FR-033 Administrator provisioning | 031, 033 | — | — | 303 |
| FR-034 Tenant and booth isolation | 031, 032, 033, 036 | 01, 14 | — | 304, 305, 306, 309, 310, 311, 327 |
| NFR-001 Offline | — | — | — | 140, 209, 210, 240, 286, 291 |
| NFR-002 Usability | — | — | — | 072, 163, 231, 236 |
| NFR-003 Data integrity | — | — | — | 125, 126, 127, 128, 129, 130, 131, 173, 187, 192, 203, 211, 238, 242, 247, 250, 268 |
| NFR-004 Authorization | — | — | — | 041, 043, 048, 100, 116, 185, 238, 275, 325 |
| NFR-005 Reliability | — | — | — | 167, 236 |
| NFR-006 Maintainability | — | — | — | 173, 210, 233, 240, 288, 294, 299, 302 |
| NFR-007 Compatibility | — | — | — | 141, 209, 285 |
| NFR-008 Performance | — | — | — | 174, 287, 292, 297, 300 |
| NFR-009 Backup | — | — | — | 025, 135, 136, 137, 144 |
| NFR-010 Privacy | — | — | — | 047, 132, 138 |
| NFR-011 Responsive layout | — | — | — | 146, 147, 148, 149, 150, 151, 152, 153, 154, 162, 176, 191, 200, 204, 231, 232, 233, 234, 237, 239, 249, 283, 290, 295, 296, 326 |
| NFR-012 Touch and input ergonomics | — | — | — | 155, 156, 157, 234 |
| NFR-013 Accessibility | — | — | — | 158, 159, 160, 164, 235, 237, 249, 284, 289, 293, 298, 301 |
| NFR-014 Business date handling | — | — | — | 139 |
| NFR-015 Concurrent use safety | — | — | — | 071, 134, 168 |
| NFR-016 Browser support | — | — | — | 161, 239 |
| NFR-017 English-only interface | — | — | — | 205 |
| BR-001 Territory-based organization | FR-003, FR-004, FR-006 | 03, 04, 05, 06 | 006, 007, 008, 009, 010, 011, 013, 014, 015, 016, 017, 018 | — |
| BR-002 Deliveryman automatically resolves assigned territory | FR-004, FR-005, FR-008 | 04, 07, 08 | 005, 009, 010, 011, 013, 014, 015, 022, 023 | — |
| BR-003 Customer daily quantity | FR-006, FR-007 | 05, 06 | 016, 017, 018, 020, 021 | — |
| BR-004 Milk allocation | FR-008 | 07, 08 | 005, 022, 023 | 028 |
| BR-005 Morning delivery | FR-008 | 07, 08 | 005, 022, 023 | — |
| BR-006 Full or partial absence | FR-009, FR-021 | 08 | 024 | — |
| BR-007 Absence-only recording by deliveryman | FR-009, FR-017 | 02, 08, 10 | 022, 024, 033, 036 | — |
| BR-008 Extra sale of undelivered milk | FR-010, FR-021 | 08 | 024 | 029 |
| BR-009 Milk return occurs after the territory round | FR-012 | 08 | 024, 030 | — |
| BR-010 Return quantity measured independently at the shop | FR-012, FR-025 (reviewer*) | 08 | 024, 030 | 175 |
| BR-011 Deliveryman records returned quantity product-wise | FR-012, FR-025, FR-026 | 08, 13 | 024, 030, 031, 032 | 217 |
| BR-012 Return verification | FR-011, FR-013, FR-025 | 08, 09, 10 | 024, 025, 033 | 175 |
| BR-013 Owner oversight | FR-024 | 02 | 036 | — |
| BR-014 Deliveryman cannot correct submitted records | FR-014, FR-015, FR-028 | 07, 09, 10, 11 | 022, 025, 026, 027, 028, 029 | 219 |
| BR-015 Owner corrections | FR-015 | 10, 11 | 026, 027 | — |
| BR-016 Customer deactivation for long pause | FR-016, FR-030 | 05, 06 | 019, 043, 044 | 244 |
| BR-017 Historical quantity consistency | FR-007, FR-029 | 05, 06 | 017, 020, 021, 042, 044 | 243 |
| BR-018 Collection cycle | FR-019 | 12 | 034 | — |
| BR-019 Absence reduction reference month | FR-018, FR-019, FR-020 | 12 | 034 | — |
| BR-020 Monthly report is informational | FR-018, FR-023 | 12 | 034, 035 | 030, 121 |
| BR-021 Daily round completed within its business day | FR-008, FR-014, FR-031 | 07, 08, 09 | 005, 022, 023, 025, 027, 029 | 068, 069, 177, 178, 179, 180 |
| BR-022 Simple territory/booth change; preserve historical records | FR-029 | 05 | 042, 044 | 181, 182, 183, 184, 186, 187, 211, 245 |
| BR-023 Customer reactivation on the same record | FR-030 | 05, 06 | 043, 044 | 065, 188, 189, 190, 191, 192, 211, 246 |
| BR-024 Mandatory return entry before submission | FR-014 | 09 | 025, 027, 029 | 193, 194, 195 |
| BR-025 Owner-submitted round: responsible deliveryman and actual submitter | FR-014, FR-031 | 09 | 025, 027, 029 | 196, 197, 198, 199, 200, 220 |
| BR-026 Owner-maintained workspace product/pack catalogue | FR-012, FR-026 | 08, 13 | 024, 030, 031, 032 | 033, 098, 201, 202, 203, 204, 211, 212, 213, 214, 215, 216 |
| BR-027 English-only interface | NFR-017 (reviewer*) | All | — | 205 |
| BR-028 One deliveryman, one active territory | FR-004 | 04 | 009, 010, 011, 013, 014, 015 | 055, 129, 206, 207, 208, 212 |
| BR-029 Reopened rounds excluded until resubmitted | FR-015, FR-018, FR-024 (reviewer*) | 02, 10, 11, 12 | 026, 027, 034, 036 | 218 |
| BR-030 Deliveryman entry scope and preservation of logged details | FR-012, FR-026 | 08, 13 | 024, 030, 031, 032 | 216, 217, 219, 220 |
| BR-031 Independent business workspaces | FR-001, FR-002, FR-032, FR-033, FR-034 | 01, 14 | 001, 002, 003, 045, 046, 047, 048 | — |
| BR-032 Booth-level operational separation | FR-003, FR-004, FR-006, FR-008, FR-013, FR-015, FR-018, FR-020, FR-023, FR-024, FR-032, FR-034 | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 14 | 005, 006, 007, 008, 009, 010, 011, 013, 014, 015, 016, 017, 018, 022, 023, 025, 026, 027, 033, 034, 035, 036, 046, 047, 048 | — |
| BR-033 Account provisioning and automatic deliveryman context | FR-001, FR-002, FR-004, FR-005, FR-027, FR-032, FR-033, FR-034 | 01, 04, 07, 13, 14 | 001, 002, 003, 004, 005, 009, 010, 011, 012, 013, 014, 015, 045, 046, 047, 048 | — |
| BR-034 Simple customer movement within a workspace | FR-006, FR-007, FR-018, FR-029, FR-030 | 05, 06, 12 | 016, 017, 018, 020, 021, 034, 042, 043, 044 | — |
| BR-035 One shared catalogue per workspace | FR-007, FR-012, FR-026 | 06, 08, 13 | 017, 020, 021, 024, 030, 031, 032 | — |
| BR-036 Separate platform maintenance and owner access | FR-022, FR-023, FR-034 | 01, 12, 13, 14 | 035, 037, 038, 039, 040, 041 | — |

## Appendix C · Acceptance dispositions

IDs refer to the exact scenario, expectations and scope policy in the v0.8.0 blueprint. Pass requires the named outcome. Fail includes decisive source contradictions or a failed required substep even where the rest was not run. Blocked identifies an unavailable prerequisite. Not run includes incomplete cases with supporting observations. The main evidence sections describe those observations.

| TC | Requirement links | Status | Decisive evidence |
|---|---|---|---|
| TC-001 | FR-001 | Pass | B1 |
| TC-002 | FR-002 | Not run | — |
| TC-003 | FR-005 | Not run | — |
| TC-004 | FR-006 | Not run | — |
| TC-005 | FR-007 | Not run | — |
| TC-006 | FR-009 | Not run | — |
| TC-007 | FR-009 | Not run | — |
| TC-008 | FR-009 | Not run | — |
| TC-009 | FR-021 | Not run | — |
| TC-010 | FR-010 | Not run | — |
| TC-011 | FR-010 | Not run | — |
| TC-012 | FR-011 | Not run | — |
| TC-013 | FR-013 | Not run | — |
| TC-014 | FR-013 | Not run | — |
| TC-015 | FR-013 | Not run | — |
| TC-016 | FR-014 | Not run | — |
| TC-017 | FR-015 | Not run | — |
| TC-018 | FR-016 | Not run | — |
| TC-019 | FR-017 | Not run | — |
| TC-020 | FR-018 | Not run | — |
| TC-021 | FR-019 | Pass | B35 |
| TC-022 | FR-019 | Not run | — |
| TC-023 | FR-020 | Not run | — |
| TC-024 | FR-022 | Not run | — |
| TC-025 | NFR-009 | Not run | — |
| TC-026 | FR-008 | Not run | — |
| TC-027 | FR-021 | Not run | — |
| TC-028 | BR-004 | Not run | — |
| TC-029 | BR-008 | Not run | — |
| TC-030 | BR-020 | Not run | — |
| TC-031 | FR-018 | Not run | — |
| TC-032 | FR-024 | Not run | — |
| TC-033 | FR-012, BR-026 | Not run | — |
| TC-034 | FR-025 | Not run | — |
| TC-035 | FR-025 | Not run | — |
| TC-036 | FR-001 | Not run | — |
| TC-037 | FR-001 | Not run | — |
| TC-038 | FR-002 | Not run | — |
| TC-039 | FR-001 | Not run | — |
| TC-040 | FR-002 | Not run | — |
| TC-041 | NFR-004 | Not run | — |
| TC-042 | FR-005 | Not run | — |
| TC-043 | NFR-004 | Not run | — |
| TC-044 | FR-004 | Not run | — |
| TC-045 | FR-027 | Not run | — |
| TC-046 | FR-027 | Not run | — |
| TC-047 | NFR-010 | Not run | — |
| TC-048 | NFR-004 | Not run | — |
| TC-049 | FR-002 | Not run | — |
| TC-050 | FR-003 | Not run | — |
| TC-051 | FR-003 | Not run | — |
| TC-052 | FR-004 | Not run | — |
| TC-053 | FR-004 | Not run | — |
| TC-054 | FR-004 | Not run | — |
| TC-055 | FR-004, BR-028 | Not run | — |
| TC-056 | FR-006 | Not run | — |
| TC-057 | FR-006 | Not run | — |
| TC-058 | FR-007 | Not run | — |
| TC-059 | FR-007 | Not run | — |
| TC-060 | FR-007 | Not run | — |
| TC-061 | FR-007 | Not run | — |
| TC-062 | FR-016 | Not run | — |
| TC-063 | FR-006 | Not run | — |
| TC-064 | FR-009 | Not run | — |
| TC-065 | FR-016, FR-030, BR-023 | Not run | — |
| TC-066 | FR-006 | Not run | — |
| TC-067 | FR-008 | Not run | — |
| TC-068 | FR-008, BR-021 | Not run | — |
| TC-069 | FR-008, BR-021 | Not run | — |
| TC-070 | FR-017 | Not run | — |
| TC-071 | NFR-015 | Not run | — |
| TC-072 | NFR-002 | Not run | — |
| TC-073 | FR-009 | Not run | — |
| TC-074 | FR-009 | Not run | — |
| TC-075 | FR-014 | Not run | — |
| TC-076 | FR-014 | Not run | — |
| TC-077 | FR-014 | Not run | — |
| TC-078 | FR-014 | Not run | — |
| TC-079 | FR-005 | Not run | — |
| TC-080 | FR-028 | Not run | — |
| TC-081 | FR-009 | Not run | — |
| TC-082 | FR-017 | Not run | — |
| TC-083 | FR-009 | Not run | — |
| TC-084 | FR-010 | Not run | — |
| TC-085 | FR-010 | Not run | — |
| TC-086 | FR-010 | Not run | — |
| TC-087 | FR-011 | Not run | — |
| TC-088 | FR-012 | Not run | — |
| TC-089 | FR-012 | Not run | — |
| TC-090 | FR-013 | Not run | — |
| TC-091 | FR-013 | Not run | — |
| TC-092 | FR-013 | Not run | — |
| TC-093 | FR-013 | Not run | — |
| TC-094 | FR-021 | Not run | — |
| TC-095 | FR-026 | Not run | — |
| TC-096 | FR-026 | Not run | — |
| TC-097 | FR-026 | Not run | — |
| TC-098 | FR-012, BR-026 | Not run | — |
| TC-099 | FR-013 | Not run | — |
| TC-100 | NFR-004 | Not run | — |
| TC-101 | FR-015 | Not run | — |
| TC-102 | FR-015 | Not run | — |
| TC-103 | FR-015 | Not run | — |
| TC-104 | FR-015 | Not run | — |
| TC-105 | FR-015 | Not run | — |
| TC-106 | FR-015 | Not run | — |
| TC-107 | FR-019 | Not run | — |
| TC-108 | FR-018 | Not run | — |
| TC-109 | FR-019 | Not run | — |
| TC-110 | FR-017 | Not run | — |
| TC-111 | FR-019 | Not run | — |
| TC-112 | FR-019 | Not run | — |
| TC-113 | FR-019 | Not run | — |
| TC-114 | FR-018 | Not run | — |
| TC-115 | FR-018 | Not run | — |
| TC-116 | NFR-004 | Not run | — |
| TC-117 | FR-024 | Not run | — |
| TC-118 | FR-024 | Not run | — |
| TC-119 | FR-024 | Not run | — |
| TC-120 | FR-024 | Not run | — |
| TC-121 | BR-020 | Not run | — |
| TC-122 | FR-024 | Not run | — |
| TC-123 | FR-023 | Not run | — |
| TC-124 | FR-020 | Not run | — |
| TC-125 | NFR-003 | Not run | — |
| TC-126 | NFR-003 | Not run | — |
| TC-127 | NFR-003 | Not run | — |
| TC-128 | NFR-003 | Not run | — |
| TC-129 | NFR-003, BR-028 | Pass | E3 |
| TC-130 | NFR-003 | Not run | — |
| TC-131 | NFR-003 | Not run | — |
| TC-132 | NFR-010 | Not run | — |
| TC-133 | FR-022 | Pass | M |
| TC-134 | NFR-015 | Not run | — |
| TC-135 | NFR-009 | Not run | — |
| TC-136 | NFR-009 | Not run | — |
| TC-137 | NFR-009 | Not run | — |
| TC-138 | NFR-010 | Not run | — |
| TC-139 | NFR-014 | Not run | — |
| TC-140 | NFR-001 | Not run | — |
| TC-141 | NFR-007 | Not run | — |
| TC-142 | FR-022 | Not run | — |
| TC-143 | FR-022 | Not run | — |
| TC-144 | NFR-009 | Not run | — |
| TC-145 | FR-022 | Fail | F05 |
| TC-146 | NFR-011 | Not run | — |
| TC-147 | NFR-011 | Not run | — |
| TC-148 | NFR-011 | Not run | — |
| TC-149 | NFR-011 | Not run | — |
| TC-150 | NFR-011 | Not run | — |
| TC-151 | NFR-011 | Not run | — |
| TC-152 | NFR-011 | Not run | — |
| TC-153 | NFR-011 | Not run | — |
| TC-154 | NFR-011 | Not run | — |
| TC-155 | NFR-012 | Not run | — |
| TC-156 | NFR-012 | Not run | — |
| TC-157 | NFR-012 | Not run | — |
| TC-158 | NFR-013 | Not run | — |
| TC-159 | NFR-013 | Not run | — |
| TC-160 | NFR-013 | Not run | — |
| TC-161 | NFR-016 | Not run | — |
| TC-162 | NFR-011 | Not run | — |
| TC-163 | NFR-002 | Not run | — |
| TC-164 | NFR-013 | Not run | — |
| TC-165 | FR-021 | Not run | — |
| TC-166 | FR-017 | Not run | — |
| TC-167 | NFR-005 | Fail | E4/F16 |
| TC-168 | NFR-015 | Not run | — |
| TC-169 | FR-015 | Not run | — |
| TC-170 | FR-007 | Not run | — |
| TC-171 | FR-018 | Not run | — |
| TC-172 | FR-005 | Not run | — |
| TC-173 | NFR-006, NFR-003 | Fail | F24 |
| TC-174 | NFR-008 | Not run | — |
| TC-175 | BR-010, BR-012 | Not run | — |
| TC-176 | FR-003, FR-004, FR-006, NFR-011 | Not run | — |
| TC-177 | FR-008, BR-021 | Not run | — |
| TC-178 | FR-014, BR-021 | Not run | — |
| TC-179 | FR-015, BR-021 | Not run | — |
| TC-180 | FR-008, BR-021 | Not run | — |
| TC-181 | FR-029, BR-022 | Not run | — |
| TC-182 | FR-029, FR-018, BR-022 | Not run | — |
| TC-183 | FR-029, BR-022 | Not run | — |
| TC-184 | FR-029, BR-022 | Not run | — |
| TC-185 | FR-029, FR-030, NFR-004 | Not run | — |
| TC-186 | FR-009, BR-022 | Not run | — |
| TC-187 | NFR-003, BR-022 | Not run | — |
| TC-188 | FR-030, BR-023 | Not run | — |
| TC-189 | FR-030, BR-023 | Not run | — |
| TC-190 | FR-030, BR-023 | Not run | — |
| TC-191 | FR-030, BR-023, NFR-011 | Blocked | F01 |
| TC-192 | NFR-003, BR-023 | Not run | — |
| TC-193 | FR-014, BR-024 | Not run | — |
| TC-194 | FR-012, BR-024 | Not run | — |
| TC-195 | FR-014, BR-024, FR-031 | Not run | — |
| TC-196 | FR-031, BR-025 | Not run | — |
| TC-197 | FR-031, BR-025 | Not run | — |
| TC-198 | FR-031, BR-025 | Not run | — |
| TC-199 | FR-031, FR-024, BR-025 | Not run | — |
| TC-200 | FR-031, BR-025, NFR-011 | Not run | — |
| TC-201 | FR-026, BR-026 | Not run | — |
| TC-202 | FR-012, BR-026 | Not run | — |
| TC-203 | NFR-003, BR-026 | Not run | — |
| TC-204 | FR-012, BR-026, NFR-011 | Not run | — |
| TC-205 | NFR-017, BR-027 | Not run | — |
| TC-206 | FR-004, BR-028 | Not run | — |
| TC-207 | FR-004, BR-028 | Not run | — |
| TC-208 | FR-005, BR-028 | Not run | — |
| TC-209 | NFR-001, NFR-007 | Not run | — |
| TC-210 | NFR-006, NFR-001 | Fail | F24 |
| TC-211 | NFR-003, BR-022, BR-023, BR-026 | Not run | — |
| TC-212 | FR-022, BR-026, BR-028 | Not run | — |
| TC-213 | FR-026, BR-026 | Not run | — |
| TC-214 | FR-026, BR-026 | Not run | — |
| TC-215 | FR-026, BR-026 | Not run | — |
| TC-216 | FR-026, BR-026, BR-030 | Not run | — |
| TC-217 | BR-030, BR-011 | Not run | — |
| TC-218 | BR-029 | Not run | — |
| TC-219 | BR-030, BR-014 | Not run | — |
| TC-220 | BR-030, BR-025 | Not run | — |
| TC-221 | FR-006 | Not run | — |
| TC-222 | FR-006 | Not run | — |
| TC-223 | FR-006 | Not run | — |
| TC-224 | FR-006 | Fail | E5/F14 |
| TC-225 | FR-004 | Not run | — |
| TC-226 | FR-004 | Fail | F08 |
| TC-227 | FR-009 | Fail | F08 |
| TC-228 | FR-015 | Not run | — |
| TC-229 | FR-018 | Fail | F08 |
| TC-230 | FR-024 | Fail | F08 |
| TC-231 | NFR-011, NFR-002 | Not run | — |
| TC-232 | NFR-011 | Not run | — |
| TC-233 | NFR-011, NFR-006 | Not run | — |
| TC-234 | NFR-011, NFR-012 | Not run | — |
| TC-235 | NFR-013 | Not run | — |
| TC-236 | NFR-002, NFR-005 | Not run | — |
| TC-237 | NFR-013, NFR-011 | Not run | — |
| TC-238 | NFR-003, NFR-004 | Not run | — |
| TC-239 | NFR-016, NFR-011 | Not run | — |
| TC-240 | NFR-001, NFR-006 | Not run | — |
| TC-241 | FR-007 | Not run | — |
| TC-242 | FR-007, NFR-003 | Not run | — |
| TC-243 | FR-007, BR-017 | Not run | — |
| TC-244 | FR-016, BR-016 | Not run | — |
| TC-245 | FR-029, BR-022 | Not run | — |
| TC-246 | FR-030, BR-023 | Not run | — |
| TC-247 | FR-006, FR-007, NFR-003 | Fail | F01 |
| TC-248 | FR-006, FR-016, FR-029, FR-030 | Not run | — |
| TC-249 | NFR-011, NFR-013 | Not run | — |
| TC-250 | FR-007, FR-030, NFR-003 | Not run | — |
| TC-251 | FR-006 | Not run | — |
| TC-252 | FR-007 | Not run | — |
| TC-253 | FR-009 | Not run | — |
| TC-254 | FR-021 | Not run | — |
| TC-255 | FR-008 | Not run | — |
| TC-256 | FR-009 | Not run | — |
| TC-257 | FR-010 | Not run | — |
| TC-258 | FR-010 | Not run | — |
| TC-259 | FR-013 | Not run | — |
| TC-260 | FR-015 | Not run | — |
| TC-261 | FR-015 | Not run | — |
| TC-262 | FR-026 | Not run | — |
| TC-263 | FR-015 | Not run | — |
| TC-264 | FR-022 | Not run | — |
| TC-265 | FR-015 | Not run | — |
| TC-266 | FR-021 | Not run | — |
| TC-267 | FR-014 | Not run | — |
| TC-268 | NFR-003 | Not run | — |
| TC-269 | FR-015 | Not run | — |
| TC-270 | FR-007 | Not run | — |
| TC-271 | FR-012 | Fail | F04 |
| TC-272 | FR-015 | Not run | — |
| TC-273 | FR-001 | Pass | B1 |
| TC-274 | FR-002 | Not run | — |
| TC-275 | NFR-004 | Not run | — |
| TC-276 | FR-027 | Pass | B1/W |
| TC-277 | FR-002 | Not run | — |
| TC-278 | FR-018 | Not run | — |
| TC-279 | FR-018 | Not run | — |
| TC-280 | FR-023 | Not run | — |
| TC-281 | FR-024 | Not run | — |
| TC-282 | FR-024 | Fail | E3/F19 |
| TC-283 | NFR-011 | Not run | — |
| TC-284 | NFR-013 | Not run | — |
| TC-285 | NFR-007 | Not run | — |
| TC-286 | NFR-001 | Not run | — |
| TC-287 | NFR-008 | Not run | — |
| TC-288 | NFR-006 | Not run | — |
| TC-289 | NFR-013 | Not run | — |
| TC-290 | NFR-011 | Not run | — |
| TC-291 | NFR-001 | Not run | — |
| TC-292 | NFR-008 | Not run | — |
| TC-293 | NFR-013 | Not run | — |
| TC-294 | NFR-006 | Not run | — |
| TC-295 | NFR-011 | Not run | — |
| TC-296 | NFR-011 | Not run | — |
| TC-297 | NFR-008 | Not run | — |
| TC-298 | NFR-013 | Not run | — |
| TC-299 | NFR-006 | Not run | — |
| TC-300 | NFR-008 | Not run | — |
| TC-301 | NFR-013 | Not run | — |
| TC-302 | NFR-006 | Not run | — |
| TC-303 | FR-033 | Not run | — |
| TC-304 | FR-034 | Not run | — |
| TC-305 | FR-034 | Not run | — |
| TC-306 | FR-034 | Not run | — |
| TC-307 | FR-001 | Not run | — |
| TC-308 | FR-002 | Not run | — |
| TC-309 | FR-034 | Not run | — |
| TC-310 | FR-034 | Not run | — |
| TC-311 | FR-034 | Not run | — |
| TC-312 | FR-032 | Not run | — |
| TC-313 | FR-032 | Not run | — |
| TC-314 | FR-003 | Not run | — |
| TC-315 | FR-004 | Not run | — |
| TC-316 | FR-006 | Not run | — |
| TC-317 | FR-029 | Not run | — |
| TC-318 | FR-029 | Not run | — |
| TC-319 | FR-029 | Not run | — |
| TC-320 | FR-018 | Not run | — |
| TC-321 | FR-024 | Not run | — |
| TC-322 | FR-026 | Not run | — |
| TC-323 | FR-022 | Not run | — |
| TC-324 | FR-022 | Fail | F05 |
| TC-325 | NFR-004 | Not run | — |
| TC-326 | NFR-011 | Not run | — |
| TC-327 | FR-034 | Not run | — |
