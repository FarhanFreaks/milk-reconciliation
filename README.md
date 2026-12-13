# DairyTrack

G6 production implementation uses the existing React/Vite client and Node/Express server with SQLite.

## Local setup

From the repository root, install the locked dependencies once.

```sh
npm ci --prefix server
npm ci --prefix client
```

Run these commands in separate terminals, then open the URL Vite prints.

```sh
npm --prefix server start
npm --prefix client run dev
```

The server defaults to port 3000. For a different backend port, set the same `PORT` in both terminals before starting the processes. The public liveness endpoint at `/api/system/health` returns `{"status":"ok"}`. The baseline client displays its connection state.

## Verification

```sh
npm --prefix server test
npm --prefix client run lint
npm --prefix client run build
```

## Environment

The development checkout was verified on Fedora Linux 43 x86_64 with Node 22.22.2, npm 10.9.7, Express 5.3.0, Vite 8.4.1, better-sqlite3 13.2.0 (SQLite 3.54.1) and Chrome 159.0.8154.58. The native driver loaded on this machine. Lab OS, browser, Node/npm versions, native-module installation and network availability still need verification on the target.

Database configuration defaults to `data/milk.db`. `DB_PATH` and `BACKUP_DIR` accept absolute paths or paths relative to the repository root. The default backup location is `../milk-backups`. `BUSINESS_TZ` defaults to `Asia/Kolkata`. Session signing will require a configured `SESSION_SECRET` when auth is implemented. The liveness server starts independently of SQLite. Database startup and versioned migrations belong to P1.

See [G6 baseline assessment](docs/G6_BASELINE.md) for roadmap status and evidence. The local frozen handoff is available under `DairyTrack_G6_Handoff/`.
