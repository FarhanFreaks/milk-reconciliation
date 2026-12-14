# DairyTrack v0.8.0 — Batch 2: authentication, workspace and booth guards

## Install and verify

Prerequisites: Batch 1 installed; migration 003 applied and all 25 integrity checks passed for both existing databases. Commit the verified Batch 1 changes to develop before installing Batch 2. Stop the server before running maintenance scripts.

From the repository root:

```bash
cd ~/milk-reconciliation
git status --short
git log -1 --oneline
for db in data/milk.db data/milk-dev.db; do
  echo "===== $db ====="
  sqlite3 -readonly "$db" 'SELECT version,name FROM schema_migrations;'
  DB_PATH="$db" node server/scripts/check-integrity.js || break
done
```

Confirm versions 1, 2, 3 and 25 passing checks for each database. Then extract the ZIP at the repository root. If downloaded to another folder, adjust the ZIP path.

```bash
unzip -o ~/Downloads/DairyTrack_Batch2.zip -d .
git status --short
cd server
npm test
```

Expected: 18 registered tests, 18 passes, 0 failures (12 existing, 4 new database/service groups and 2 new HTTP groups). New tests use temporary databases, not existing records. Expected intentional error-handling stack trace may still appear. No npm installation, schema migration or new dependency is required. Do not commit until the actual test run is green. Stop if the expected results differ.

## Activate existing development accounts (optional manual smoke test)

Batch 1 intentionally left synthetic users with the disabled placeholder hash. Do not reseed the existing development database. This trusted CLI updates only one synthetic placeholder account in an explicitly named dev/demo database. It will refuse accounts that already have passwords. From the root, after tests pass, with the server stopped:

```bash
DB_PATH=data/milk-dev.db node server/scripts/activate-demo-account.js owner
DB_PATH=data/milk-dev.db node server/scripts/activate-demo-account.js lineman1
```

Choose separate temporary passwords (8–72 characters, different from username) and enter them twice in the hidden prompt. Do not put passwords into commands, chat, Git or screenshots. Nothing is echoed. Existing IDs, rounds and customer records are preserved. The account must change the temporary password on first login. The script does not reset real accounts. To create a fresh two-workspace demo fixture, use the existing seed-demo CLI with a NEW explicit dev/demo path, not the populated development file; then activate only accounts you need.

## Provision an owner (optional; not required for the existing fixture)

Use the trusted OS administrator CLI to create a new workspace in an already migrated database, preferably a disposable copy for verification. It requires an explicit existing database path and an interactive confirmation. Do not create an unwanted real workspace.

```bash
DB_PATH=data/milk-dev.db node server/scripts/create-workspace.js
```

Enter workspace name, owner username, display name and a temporary password. The CLI creates exactly one owner and five workspace-scoped catalogue presets in one transaction. No booths are created; the owner creates the first through API-047 after password change. A duplicate username or database error rolls back the whole operation. There is no administrator login or public signup route. This is an OS-trusted maintenance operation, not exposed in HTTP. The test suite exercises provisioning service rollback; interactive terminal input still needs manual smoke verification.

## Implemented API contracts

| ID | Method/path | Result |
|---|---|---|
| API-001 | POST /api/auth/owner/login | owner user + session cookie |
| API-045 | POST /api/auth/lineman/login | deliveryman user + session cookie |
| API-002 | POST /api/auth/logout | 204; server revokes cookie's session |
| API-003 | GET /api/auth/me | live user, businessDate, timeZone |
| API-004 | POST /api/auth/change-password | 204; revokes existing sessions and rotates current cookie |
| API-046 | GET /api/workspace/booths | own workspace and own booth list |
| API-047 | POST /api/workspace/booths | 201, creates own booth |
| API-048 | PATCH /api/workspace/booths/:boothId | 200, renames own active booth |

Login body is exactly username/password. Password change body is exactly currentPassword/newPassword. Booth create/rename body is exactly name. Logout takes no body or an empty object. Legacy POST /api/auth/login is not registered. Auth endpoints are non-cacheable. API-037 remains unchanged.

## Architecture and security decisions

- No new npm dependencies; reuse existing scrypt service, better-sqlite3 and Express 5. No schema changes. The browser receives a cryptographically random 256-bit opaque token; the session row stores its SHA-256 digest, not the token. Existing SESSION_SECRET config remains but is not needed for this opaque-token implementation. Session data is `{}`; scope always resolved from live user, workspace and booth. No client token in JSON or localStorage.
- Cookie is HttpOnly, SameSite=Lax, path `/`, Secure only when Express reports HTTPS. Session cookie has no persistent browser expiry; server has rolling idle timeout. Defaults (OD-012): owner 8h, deliveryman 12h; OWNER_IDLE_HOURS / LINEMAN_IDLE_HOURS may override with positive values up to 168 hours. These are development defaults awaiting owner approval. Server restart preserves unexpired rows if the browser retains its cookie. Login rotates session; password change revokes all prior sessions and issues new cookie. Disabled context invalidates a presented session.
- Login shares five-failure / five-minute account lock across both role portals, persisted in users. Unknown accounts use a dummy scrypt hash and bounded in-memory failure limiter; per-IP/username key, five failures. The limiter also bounds in-flight expensive operations (2 per IP, 8 per process). This is local/single-process protection, not distributed production abuse protection. A valid session cannot switch portal roles without signing out. Correct password for disabled account yields generic unavailable 403; wrong role/password yields generic 401. No raw secret in logs.
- Same-origin check rejects foreign Origin on unsafe methods and cross-site browser requests. Origin-less trusted CLI/native requests remain allowed; no CORS. Local development permits loopback Vite port 5173; APP_ORIGIN can explicitly configure another trusted UI origin. Do not configure arbitrary origins. Reverse proxy trust, HTTPS and deployment hardening are deferred; no public deployment is certified. Password input in maintenance CLI is TTY-only (Fedora/Linux), with hidden entry. Usernames for newly provisioned owners use the existing letters/digits/._- convention, start with a letter or digit; legacy usernames remain usable.
- Owner scope comes from authenticated workspace and explicit booth URL. Deliveryman scope comes from account booth plus date-effective assignment, never a selected booth. `AccessPolicy.historicalRound` checks original round responsibility; future route-specific guards must enforce actual allowed state/date, nested IDs, atomic writes and scoped response data. Inactive owner booth historical reads are permitted only when route explicitly enables them. No production test/probe routes are shipped.
- API-046–048 backend implemented early to exercise real forced-password and tenant boundaries. UI-14 and other domain APIs remain future work. Do not treat reusable middleware as proof of isolation of unimplemented domain endpoints. All future queries must use the authenticated scope and tests per route. No deployment, backup restore, customer transfers, round, or report code changed here.

## Verification and known limitations

Container verification: 9/9 combined database and service tests passed using Node 22 built-in SQLite through a temporary compatibility adapter (5 Batch 1 database tests and 4 new tests). All delivered JavaScript files passed syntax checks. The adapter is not included. Actual Express HTTP tests, actual better-sqlite3 execution, TTY prompts, browser login, HTTPS cookie flags and deployment have not been run in this environment. The two HTTP test groups are supplied for Fedora. Run `npm test` and share the complete result before accepting P2. Future tests for every actual business endpoint and frontend navigation remain pending. No actual database, existing project repository or Git history was changed by preparing this package.
