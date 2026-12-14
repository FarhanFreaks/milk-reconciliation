# DairyTrack — Batch 6A: frontend foundation

## Scope and source

Based on the supplied Stitch export (`Pasted text(20261214-074634).txt`, 28 HTML documents) and v0.8.0 design/execution and project specification. Backend Batch 5 is required. This package implements UI-01A/B, UI-02, UI-14, account password change, and the initial read-only UI-07 home/history. All other routes are explicitly pending, not fake mock interactions. The older Stitch files are design references; their embedded synthetic data, QA preview selectors, static HTML navigation and CDN runtime are not copied into the React app. UI-14 and booth selection adapt the newer business architecture with the same tokens. Plain CSS, function components, native dialogs, local SVG icons, and React Router; no UI framework.

## Install

1. Stop existing Vite and Express servers. Ensure all previous backend files, including Batch 5, are present and committed or otherwise safely saved. From repository root:

```bash
cd ~/milk-reconciliation
unzip -l ~/Downloads/DairyTrack_Batch6A.zip
unzip -o ~/Downloads/DairyTrack_Batch6A.zip -d .
git diff --check
cd client
npm install react-router-dom @fontsource-variable/manrope
node --test tests/format.test.mjs
npm run build
```

This intentionally does not replace the existing package.json, package lock or vite.config.js. Install the two dependencies while internet is available, before offline lab use. The font package is bundled by Vite, not fetched at runtime. Existing React/Vite dependencies must already be installed. All JSX assumes the existing React Vite plugin (automatic JSX transform). No changes to server source or database migration.

2. Ensure existing `client/vite.config.js` forwards `/api` to Express. Retain the installed React plugin and other config. Merge this server field (do not duplicate it):

```js
server: {
  port: 5173,
  strictPort: true,
  proxy: {
    '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true },
  },
},
```

If using `vite preview`, configure the same `preview.proxy` for local testing; production must serve SPA fallback and `/api` on the same origin. Do not allow arbitrary cross-origin requests. No production deployment is included. If testing with a physical phone using a local network, the server origin guard must allow the exact Vite LAN origin via `APP_ORIGIN`; run Vite with `--host 0.0.0.0` only on a trusted network, and do not expose the development server publicly.

3. Terminal A (repository root):

```bash
cd ~/milk-reconciliation/server
DB_PATH=data/milk-dev.db npm run dev
```

4. Terminal B:

```bash
cd ~/milk-reconciliation/client
npm run dev
```

Open `http://localhost:5173/owner/login` or `/lineman/login`. Use already activated demo accounts, not passwords from screenshots. Sign out before switching roles. The default root resolves by session role. No passwords or session identifiers are stored in localStorage (only the appearance preference). First login must change password. The server issues and rotates the HttpOnly cookie.

## Local acceptance checklist

- Run the backend `npm test` separately and expect 44 tests if Batches 1–5 are installed; all tests must pass before committing. Only 30 are previously user-confirmed in conversation.
- Run `node --test tests/format.test.mjs` in client; expect 3 passing tests. Run `npm run build` and inspect any errors. Use both terminals.
- Sign in as owner; with exactly one active booth, redirect directly to its dashboard. Select workspace management from the booth dropdown. With zero active booths (e.g., MILKY if none added), show Add first booth. Create/rename booth only if intended; no new workspace creation from UI. With multiple active booths, choose one after sign-in.
- Try the foreign booth's URL with the MILKY owner; no other workspace data should render. Switch own booths, back/forward, and reload direct URLs. Dashboard resets scope-dependent filters and aborts old requests. Use separate browser profiles for simultaneous different account testing, since same-origin tabs share a session cookie.
- Demo Workspace A / Booth 1: date 2026-12-06; territory all; explicit reference month 2026-11. Expected coverage 2/3; allocated 14.825 L; undelivered 2.825 L; extra 1 L; expected 1.825 L; actual 1.66 L; difference −165 ml. Monthly: 7 complete absence days, 2 L partial, 5 customers. Default reference month for Dec 6 is October; explicitly choose November for this fixture. Compare mobile and desktop figures. Change filters, reset, ledger filter, expand rows. At current date there may be no submitted rounds, so historical date is essential.
- On mobile use the Filters sheet: edit then Apply; close without applying must discard pending selections. Verify 320, 390, 768, 1024, 1440 widths and all three appearance preferences. System follows OS. Native dialogs should keep focus inside and return focus when dismissed; forced password change cannot be dismissed except signing out. Verify keyboard, reduced motion, contrast, and no clipped content.
- Deliveryman login `lineman1`: current booth displayed, date-effective assignment, allocation preview and history. If no assignment, contact-owner message and no Round/Return navigation. The daily entry/review UI remains a pending page, not a working write workflow.
- Test network errors by stopping Express; retry after restarting. No synthetic fallback or fake success. Do not publish any credentials, hashes or real customer records.

## Implementation boundary / decisions

- UI-02 follows the Stitch structure: desktop centered navigation, frosted header, daily-coverage/return hero, attention panel, territory table and monthly disclosure. Mobile has the Crystal Dock, sheet filters and expandable ledger. Exact visual fidelity and the full 24-technique motion register are not yet verified; native dialogs and a three-choice appearance select replace the prototype's imperative scripts. Deliveryman UI-07 is an initial read-only adaptation; remaining UI-07 details, workflow actions and UI-08/09 will be completed with the daily round forms. UI-03/04/05/06/10/11/12/13 are not yet implemented except the account password form. Explicit pending pages retain the navigation structure for future batches. Settings/integrity API-038 still pending from backend Batch 5. Inactive booth dashboard uses date-returned territories for filters because the existing territories API disallows inactive booth access. Current scope switch always goes to the target dashboard; no editable round/customer forms exist in this package. The next batches must implement pending write guards before allowing switching from them.
- Real data only; no sample fixtures in the client. Zero versus unavailable quantities preserved. Current date originates from `/auth/me`; automatic midnight rollover is not yet implemented and a reload refreshes the date. Session errors from data fetches return to login; logout waits for server success.
- Existing package.json/Vite config was not available for direct inspection. Dependency installation, build, live browser and HTTP tests on Fedora are required. JavaScript/JSX parse checks, local import resolution, CSS parse checks and three pure utility tests were run in the container. No claim of full UI or production acceptance.

## Next frontend batches

6B: owner master-data screens and workspace catalogue (UI-03 through UI-06, UI-13 catalogue). 6C: daily rounds, review, corrections and reports (UI-08 through UI-12), finish UI-07. 6D: settings/integrity, accessibility, motion and visual parity, end-to-end verification. Backend remains separate; no migration or reseed required for 6A.
