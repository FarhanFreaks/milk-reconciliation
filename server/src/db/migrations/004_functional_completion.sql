-- DairyTrack v0.8.0 | Functional completion schema additions (F02, F14, F15)
-- Do not edit applied migrations 001..003.

CREATE TABLE idempotency_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    booth_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    route_key TEXT NOT NULL CHECK (length(trim(route_key)) BETWEEN 1 AND 80),
    idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 128),
    request_hash TEXT NOT NULL,
    status_code INTEGER NOT NULL CHECK (typeof(status_code) = 'integer'),
    response_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(workspace_id, booth_id, user_id, route_key, idempotency_key),
    FOREIGN KEY (workspace_id, booth_id) REFERENCES booths(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, user_id) REFERENCES users(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_idempotency_keys_created ON idempotency_keys(created_at);

ALTER TABLE customers ADD COLUMN row_version INTEGER NOT NULL DEFAULT 1 CHECK (typeof(row_version) = 'integer' AND row_version >= 1);

ALTER TABLE daily_rounds ADD COLUMN return_recheck_required INTEGER NOT NULL DEFAULT 0 CHECK (return_recheck_required IN (0,1));
