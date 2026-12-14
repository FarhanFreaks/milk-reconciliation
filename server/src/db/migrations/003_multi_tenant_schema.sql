-- DairyTrack v0.8.0 / STEP-049. Requires migrate.js maintenance transaction.
-- Explicit mapping is supplied by the runner after legacy integrity checks.
-- Do not execute this file directly or edit 001/002.
CREATE TABLE workspaces (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE booths (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
 name TEXT NOT NULL COLLATE NOCASE CHECK(length(trim(name)) BETWEEN 1 AND 60),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(workspace_id, name), UNIQUE(workspace_id, id)
);
INSERT INTO workspaces(id,name,created_at,updated_at)
 SELECT 1,workspace_name,stamp,stamp FROM temp.tenant_migration_mapping WHERE populated=1;
INSERT INTO booths(id,workspace_id,name,created_at,updated_at)
 SELECT 1,1,booth_name,stamp,stamp FROM temp.tenant_migration_mapping WHERE populated=1;
CREATE TEMP TABLE tenant_migration_assert (ok INTEGER NOT NULL CHECK(ok=1));
CREATE TEMP TABLE tenant_old_sequence AS SELECT name,seq FROM sqlite_sequence;


CREATE TABLE new_users (
    workspace_id INTEGER NOT NULL,
    booth_id INTEGER NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(username) BETWEEN 3 AND 40),
    display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 60),
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner','lineman')),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1)),
    failed_login_count INTEGER NOT NULL DEFAULT 0 CHECK (typeof(failed_login_count) = 'integer'),
    locked_until TEXT NULL,
    last_login_at TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, booth_id) REFERENCES booths(workspace_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id),
    UNIQUE(workspace_id, booth_id, id),
    CHECK ((role='owner' AND booth_id IS NULL) OR (role='lineman' AND booth_id IS NOT NULL))
);

INSERT INTO new_users (workspace_id, booth_id, id, username, display_name, password_hash, role, active, must_change_password, failed_login_count, locked_until, last_login_at, created_at, updated_at)
 SELECT 1, CASE WHEN role='owner' THEN NULL ELSE 1 END, id, username, display_name, password_hash, role, active, must_change_password, failed_login_count, locked_until, last_login_at, created_at, updated_at FROM users;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, username, display_name, password_hash, role, active, must_change_password, failed_login_count, locked_until, last_login_at, created_at, updated_at FROM users EXCEPT SELECT id, username, display_name, password_hash, role, active, must_change_password, failed_login_count, locked_until, last_login_at, created_at, updated_at FROM new_users) AND NOT EXISTS (SELECT id, username, display_name, password_hash, role, active, must_change_password, failed_login_count, locked_until, last_login_at, created_at, updated_at FROM new_users EXCEPT SELECT id, username, display_name, password_hash, role, active, must_change_password, failed_login_count, locked_until, last_login_at, created_at, updated_at FROM users) AND (SELECT COUNT(*) FROM new_users)=(SELECT COUNT(*) FROM users));

CREATE TABLE new_territories (
    workspace_id INTEGER NOT NULL,
    booth_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE CHECK (length(name) BETWEEN 1 AND 60),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, booth_id) REFERENCES booths(workspace_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id),
    UNIQUE(workspace_id, booth_id, id),
    UNIQUE(booth_id, name)
);

INSERT INTO new_territories (workspace_id, booth_id, id, name, active, created_at, updated_at)
 SELECT 1, 1, id, name, active, created_at, updated_at FROM territories;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, name, active, created_at, updated_at FROM territories EXCEPT SELECT id, name, active, created_at, updated_at FROM new_territories) AND NOT EXISTS (SELECT id, name, active, created_at, updated_at FROM new_territories EXCEPT SELECT id, name, active, created_at, updated_at FROM territories) AND (SELECT COUNT(*) FROM new_territories)=(SELECT COUNT(*) FROM territories));

CREATE TABLE new_territory_assignments (
    workspace_id INTEGER NOT NULL,
    booth_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    territory_id INTEGER NOT NULL REFERENCES territories(id) ON DELETE RESTRICT,
    lineman_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    effective_from TEXT NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    effective_to TEXT NULL CHECK (effective_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL,
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, booth_id) REFERENCES booths(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, booth_id, territory_id) REFERENCES territories(workspace_id, booth_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, booth_id, lineman_user_id) REFERENCES users(workspace_id, booth_id, id) ON DELETE RESTRICT
);

INSERT INTO new_territory_assignments (workspace_id, booth_id, id, territory_id, lineman_user_id, effective_from, effective_to, created_at)
 SELECT 1, 1, id, territory_id, lineman_user_id, effective_from, effective_to, created_at FROM territory_assignments;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, territory_id, lineman_user_id, effective_from, effective_to, created_at FROM territory_assignments EXCEPT SELECT id, territory_id, lineman_user_id, effective_from, effective_to, created_at FROM new_territory_assignments) AND NOT EXISTS (SELECT id, territory_id, lineman_user_id, effective_from, effective_to, created_at FROM new_territory_assignments EXCEPT SELECT id, territory_id, lineman_user_id, effective_from, effective_to, created_at FROM territory_assignments) AND (SELECT COUNT(*) FROM new_territory_assignments)=(SELECT COUNT(*) FROM territory_assignments));

CREATE TABLE new_customers (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    phone TEXT NULL CHECK (phone IS NULL OR length(phone) <= 20),
    territory_id INTEGER NOT NULL REFERENCES territories(id) ON DELETE RESTRICT,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    active_from TEXT NOT NULL CHECK (active_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    active_until TEXT NULL CHECK (active_until GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL,
    deactivated_at TEXT NULL,
    updated_at TEXT NOT NULL,
    CHECK ((active = 1 AND active_until IS NULL) OR (active = 0 AND active_until IS NOT NULL)),
    CHECK (active_until IS NULL OR active_until >= active_from),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, territory_id) REFERENCES territories(workspace_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id)
);

INSERT INTO new_customers (workspace_id, id, name, phone, territory_id, active, active_from, active_until, created_at, deactivated_at, updated_at)
 SELECT 1, id, name, phone, territory_id, active, active_from, active_until, created_at, deactivated_at, updated_at FROM customers;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, name, phone, territory_id, active, active_from, active_until, created_at, deactivated_at, updated_at FROM customers EXCEPT SELECT id, name, phone, territory_id, active, active_from, active_until, created_at, deactivated_at, updated_at FROM new_customers) AND NOT EXISTS (SELECT id, name, phone, territory_id, active, active_from, active_until, created_at, deactivated_at, updated_at FROM new_customers EXCEPT SELECT id, name, phone, territory_id, active, active_from, active_until, created_at, deactivated_at, updated_at FROM customers) AND (SELECT COUNT(*) FROM new_customers)=(SELECT COUNT(*) FROM customers));

CREATE TABLE new_customer_territory_history (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    territory_id INTEGER NOT NULL REFERENCES territories(id) ON DELETE RESTRICT,
    effective_from TEXT NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    effective_to TEXT NULL CHECK (effective_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL,
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
    UNIQUE(customer_id, effective_from),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, customer_id) REFERENCES customers(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, territory_id) REFERENCES territories(workspace_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id)
);

INSERT INTO new_customer_territory_history (workspace_id, id, customer_id, territory_id, effective_from, effective_to, created_at)
 SELECT 1, id, customer_id, territory_id, effective_from, effective_to, created_at FROM customer_territory_history;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, customer_id, territory_id, effective_from, effective_to, created_at FROM customer_territory_history EXCEPT SELECT id, customer_id, territory_id, effective_from, effective_to, created_at FROM new_customer_territory_history) AND NOT EXISTS (SELECT id, customer_id, territory_id, effective_from, effective_to, created_at FROM new_customer_territory_history EXCEPT SELECT id, customer_id, territory_id, effective_from, effective_to, created_at FROM customer_territory_history) AND (SELECT COUNT(*) FROM new_customer_territory_history)=(SELECT COUNT(*) FROM customer_territory_history));

CREATE TABLE new_customer_active_periods (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    active_from TEXT NOT NULL CHECK (active_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    active_until TEXT NULL CHECK (active_until GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL,
    CHECK (active_until IS NULL OR active_until >= active_from),
    UNIQUE(customer_id, active_from),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, customer_id) REFERENCES customers(workspace_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id)
);

INSERT INTO new_customer_active_periods (workspace_id, id, customer_id, active_from, active_until, created_at)
 SELECT 1, id, customer_id, active_from, active_until, created_at FROM customer_active_periods;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, customer_id, active_from, active_until, created_at FROM customer_active_periods EXCEPT SELECT id, customer_id, active_from, active_until, created_at FROM new_customer_active_periods) AND NOT EXISTS (SELECT id, customer_id, active_from, active_until, created_at FROM new_customer_active_periods EXCEPT SELECT id, customer_id, active_from, active_until, created_at FROM customer_active_periods) AND (SELECT COUNT(*) FROM new_customer_active_periods)=(SELECT COUNT(*) FROM customer_active_periods));

CREATE TABLE new_customer_quantity_history (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    quantity_ml INTEGER NOT NULL CHECK (quantity_ml > 0 AND quantity_ml <= 100000) CHECK (typeof(quantity_ml) = 'integer'),
    composition_mode TEXT NOT NULL DEFAULT 'legacy' CHECK (composition_mode IN ('legacy','packets')),
    effective_from TEXT NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    effective_to TEXT NULL CHECK (effective_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL,
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
    UNIQUE(customer_id, effective_from),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, customer_id) REFERENCES customers(workspace_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id),
    UNIQUE(workspace_id, customer_id, id)
);

INSERT INTO new_customer_quantity_history (workspace_id, id, customer_id, quantity_ml, composition_mode, effective_from, effective_to, created_at)
 SELECT 1, id, customer_id, quantity_ml, composition_mode, effective_from, effective_to, created_at FROM customer_quantity_history;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, customer_id, quantity_ml, composition_mode, effective_from, effective_to, created_at FROM customer_quantity_history EXCEPT SELECT id, customer_id, quantity_ml, composition_mode, effective_from, effective_to, created_at FROM new_customer_quantity_history) AND NOT EXISTS (SELECT id, customer_id, quantity_ml, composition_mode, effective_from, effective_to, created_at FROM new_customer_quantity_history EXCEPT SELECT id, customer_id, quantity_ml, composition_mode, effective_from, effective_to, created_at FROM customer_quantity_history) AND (SELECT COUNT(*) FROM new_customer_quantity_history)=(SELECT COUNT(*) FROM customer_quantity_history));

CREATE TABLE new_return_product_presets (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_name TEXT NOT NULL COLLATE NOCASE CHECK (length(product_name) BETWEEN 1 AND 60),
    pack_size_ml INTEGER NOT NULL CHECK (pack_size_ml > 0 AND pack_size_ml <= 20000) CHECK (typeof(pack_size_ml) = 'integer'),
    sort_order INTEGER NOT NULL DEFAULT 0 CHECK (typeof(sort_order) = 'integer'),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at TEXT NOT NULL,
    retired_at TEXT NULL,
    retired_by_user_id INTEGER NULL REFERENCES users(id) ON DELETE RESTRICT,
    UNIQUE (workspace_id, product_name, pack_size_ml),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, retired_by_user_id) REFERENCES users(workspace_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id)
);

INSERT INTO new_return_product_presets (workspace_id, id, product_name, pack_size_ml, sort_order, active, created_at, retired_at, retired_by_user_id)
 SELECT 1, id, product_name, pack_size_ml, sort_order, active, created_at, retired_at, retired_by_user_id FROM return_product_presets WHERE (SELECT populated FROM temp.tenant_migration_mapping)=1;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, product_name, pack_size_ml, sort_order, active, created_at, retired_at, retired_by_user_id FROM return_product_presets WHERE (SELECT populated FROM temp.tenant_migration_mapping)=1 EXCEPT SELECT id, product_name, pack_size_ml, sort_order, active, created_at, retired_at, retired_by_user_id FROM new_return_product_presets) AND NOT EXISTS (SELECT id, product_name, pack_size_ml, sort_order, active, created_at, retired_at, retired_by_user_id FROM new_return_product_presets EXCEPT SELECT id, product_name, pack_size_ml, sort_order, active, created_at, retired_at, retired_by_user_id FROM return_product_presets WHERE (SELECT populated FROM temp.tenant_migration_mapping)=1) AND (SELECT COUNT(*) FROM new_return_product_presets)=(SELECT COUNT(*) FROM return_product_presets WHERE (SELECT populated FROM temp.tenant_migration_mapping)=1));

CREATE TABLE new_customer_quantity_packets (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quantity_history_id INTEGER NOT NULL REFERENCES customer_quantity_history(id) ON DELETE RESTRICT,
    product_preset_id INTEGER NOT NULL REFERENCES return_product_presets(id) ON DELETE RESTRICT,
    product_name_snapshot TEXT NOT NULL,
    unit_volume_ml INTEGER NOT NULL CHECK (typeof(unit_volume_ml) = 'integer' AND unit_volume_ml >= 1 AND unit_volume_ml <= 20000),
    quantity_count INTEGER NOT NULL CHECK (typeof(quantity_count) = 'integer' AND quantity_count >= 1 AND quantity_count <= 1000),
    UNIQUE(quantity_history_id, product_preset_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, product_preset_id) REFERENCES return_product_presets(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, quantity_history_id) REFERENCES customer_quantity_history(workspace_id, id) ON DELETE RESTRICT
);

INSERT INTO new_customer_quantity_packets (workspace_id, id, quantity_history_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count)
 SELECT 1, id, quantity_history_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM customer_quantity_packets;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, quantity_history_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM customer_quantity_packets EXCEPT SELECT id, quantity_history_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM new_customer_quantity_packets) AND NOT EXISTS (SELECT id, quantity_history_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM new_customer_quantity_packets EXCEPT SELECT id, quantity_history_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM customer_quantity_packets) AND (SELECT COUNT(*) FROM new_customer_quantity_packets)=(SELECT COUNT(*) FROM customer_quantity_packets));

CREATE TABLE new_daily_rounds (
    workspace_id INTEGER NOT NULL,
    booth_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    territory_id INTEGER NOT NULL REFERENCES territories(id) ON DELETE RESTRICT,
    delivery_date TEXT NOT NULL CHECK (delivery_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    lineman_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','reopened')),
    allocated_ml INTEGER NOT NULL CHECK (allocated_ml >= 0) CHECK (typeof(allocated_ml) = 'integer'),
    quantity_mode TEXT NOT NULL DEFAULT 'legacy' CHECK (quantity_mode IN ('legacy','packets')),
    total_undelivered_ml INTEGER NOT NULL DEFAULT 0 CHECK (total_undelivered_ml >= 0) CHECK (typeof(total_undelivered_ml) = 'integer'),
    extra_sales_ml INTEGER NOT NULL DEFAULT 0 CHECK (extra_sales_ml >= 0) CHECK (typeof(extra_sales_ml) = 'integer'),
    extra_sales_note TEXT NULL CHECK (extra_sales_note IS NULL OR length(extra_sales_note) <= 200),
    expected_return_ml INTEGER NULL CHECK (expected_return_ml IS NULL OR expected_return_ml >= 0) CHECK (typeof(expected_return_ml) = 'integer' OR expected_return_ml IS NULL),
    return_entered INTEGER NOT NULL DEFAULT 0 CHECK (return_entered IN (0,1)),
    actual_return_ml INTEGER NULL CHECK (actual_return_ml IS NULL OR actual_return_ml >= 0) CHECK (typeof(actual_return_ml) = 'integer' OR actual_return_ml IS NULL),
    difference_ml INTEGER NULL CHECK (typeof(difference_ml) = 'integer' OR difference_ml IS NULL),
    reconciliation_status TEXT NOT NULL DEFAULT 'pending' CHECK (reconciliation_status IN ('pending','matched','mismatch')),
    row_version INTEGER NOT NULL DEFAULT 1 CHECK (typeof(row_version) = 'integer'),
    created_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    submitted_by_user_id INTEGER NULL REFERENCES users(id) ON DELETE RESTRICT,
    submitted_at TEXT NULL,
    reopened_by_user_id INTEGER NULL REFERENCES users(id) ON DELETE RESTRICT,
    reopened_at TEXT NULL,
    corrected_by_user_id INTEGER NULL REFERENCES users(id) ON DELETE RESTRICT,
    corrected_at TEXT NULL,
    UNIQUE (territory_id, delivery_date),
    CHECK ((status = 'draft' AND submitted_at IS NULL) OR (status <> 'draft' AND submitted_at IS NOT NULL)),
    CHECK (return_entered = 1 OR (actual_return_ml IS NULL AND difference_ml IS NULL AND reconciliation_status = 'pending')),
    CHECK (status <> 'submitted' OR (return_entered = 1 AND expected_return_ml IS NOT NULL)),
    CHECK (reconciliation_status <> 'matched' OR (difference_ml IS NOT NULL AND difference_ml = 0)),
    CHECK (reconciliation_status <> 'mismatch' OR (difference_ml IS NOT NULL AND difference_ml <> 0)),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, booth_id) REFERENCES booths(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, booth_id, territory_id) REFERENCES territories(workspace_id, booth_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, booth_id, lineman_user_id) REFERENCES users(workspace_id, booth_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, created_by_user_id) REFERENCES users(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, submitted_by_user_id) REFERENCES users(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, reopened_by_user_id) REFERENCES users(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, corrected_by_user_id) REFERENCES users(workspace_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id),
    UNIQUE(workspace_id, booth_id, id)
);

INSERT INTO new_daily_rounds (workspace_id, booth_id, id, territory_id, delivery_date, lineman_user_id, status, allocated_ml, quantity_mode, total_undelivered_ml, extra_sales_ml, extra_sales_note, expected_return_ml, return_entered, actual_return_ml, difference_ml, reconciliation_status, row_version, created_by_user_id, created_at, updated_at, submitted_by_user_id, submitted_at, reopened_by_user_id, reopened_at, corrected_by_user_id, corrected_at)
 SELECT 1, 1, id, territory_id, delivery_date, lineman_user_id, status, allocated_ml, quantity_mode, total_undelivered_ml, extra_sales_ml, extra_sales_note, expected_return_ml, return_entered, actual_return_ml, difference_ml, reconciliation_status, row_version, created_by_user_id, created_at, updated_at, submitted_by_user_id, submitted_at, reopened_by_user_id, reopened_at, corrected_by_user_id, corrected_at FROM daily_rounds;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, territory_id, delivery_date, lineman_user_id, status, allocated_ml, quantity_mode, total_undelivered_ml, extra_sales_ml, extra_sales_note, expected_return_ml, return_entered, actual_return_ml, difference_ml, reconciliation_status, row_version, created_by_user_id, created_at, updated_at, submitted_by_user_id, submitted_at, reopened_by_user_id, reopened_at, corrected_by_user_id, corrected_at FROM daily_rounds EXCEPT SELECT id, territory_id, delivery_date, lineman_user_id, status, allocated_ml, quantity_mode, total_undelivered_ml, extra_sales_ml, extra_sales_note, expected_return_ml, return_entered, actual_return_ml, difference_ml, reconciliation_status, row_version, created_by_user_id, created_at, updated_at, submitted_by_user_id, submitted_at, reopened_by_user_id, reopened_at, corrected_by_user_id, corrected_at FROM new_daily_rounds) AND NOT EXISTS (SELECT id, territory_id, delivery_date, lineman_user_id, status, allocated_ml, quantity_mode, total_undelivered_ml, extra_sales_ml, extra_sales_note, expected_return_ml, return_entered, actual_return_ml, difference_ml, reconciliation_status, row_version, created_by_user_id, created_at, updated_at, submitted_by_user_id, submitted_at, reopened_by_user_id, reopened_at, corrected_by_user_id, corrected_at FROM new_daily_rounds EXCEPT SELECT id, territory_id, delivery_date, lineman_user_id, status, allocated_ml, quantity_mode, total_undelivered_ml, extra_sales_ml, extra_sales_note, expected_return_ml, return_entered, actual_return_ml, difference_ml, reconciliation_status, row_version, created_by_user_id, created_at, updated_at, submitted_by_user_id, submitted_at, reopened_by_user_id, reopened_at, corrected_by_user_id, corrected_at FROM daily_rounds) AND (SELECT COUNT(*) FROM new_daily_rounds)=(SELECT COUNT(*) FROM daily_rounds));

CREATE TABLE new_daily_round_customers (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    quantity_history_id INTEGER NOT NULL REFERENCES customer_quantity_history(id) ON DELETE RESTRICT,
    regular_quantity_ml_snapshot INTEGER NOT NULL CHECK (typeof(regular_quantity_ml_snapshot) = 'integer' AND regular_quantity_ml_snapshot >= 1 AND regular_quantity_ml_snapshot <= 100000),
    UNIQUE(daily_round_id, customer_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, daily_round_id) REFERENCES daily_rounds(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, customer_id) REFERENCES customers(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, quantity_history_id) REFERENCES customer_quantity_history(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, customer_id, quantity_history_id) REFERENCES customer_quantity_history(workspace_id, customer_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id)
);

INSERT INTO new_daily_round_customers (workspace_id, id, daily_round_id, customer_id, quantity_history_id, regular_quantity_ml_snapshot)
 SELECT 1, id, daily_round_id, customer_id, quantity_history_id, regular_quantity_ml_snapshot FROM daily_round_customers;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, daily_round_id, customer_id, quantity_history_id, regular_quantity_ml_snapshot FROM daily_round_customers EXCEPT SELECT id, daily_round_id, customer_id, quantity_history_id, regular_quantity_ml_snapshot FROM new_daily_round_customers) AND NOT EXISTS (SELECT id, daily_round_id, customer_id, quantity_history_id, regular_quantity_ml_snapshot FROM new_daily_round_customers EXCEPT SELECT id, daily_round_id, customer_id, quantity_history_id, regular_quantity_ml_snapshot FROM daily_round_customers) AND (SELECT COUNT(*) FROM new_daily_round_customers)=(SELECT COUNT(*) FROM daily_round_customers));

CREATE TABLE new_daily_round_customer_packets (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    product_preset_id INTEGER NOT NULL REFERENCES return_product_presets(id) ON DELETE RESTRICT,
    product_name_snapshot TEXT NOT NULL,
    unit_volume_ml INTEGER NOT NULL CHECK (typeof(unit_volume_ml) = 'integer' AND unit_volume_ml >= 1 AND unit_volume_ml <= 20000),
    quantity_count INTEGER NOT NULL CHECK (typeof(quantity_count) = 'integer' AND quantity_count >= 1 AND quantity_count <= 1000),
    UNIQUE(daily_round_id, customer_id, product_preset_id),
    FOREIGN KEY (daily_round_id, customer_id) REFERENCES daily_round_customers(daily_round_id, customer_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, daily_round_id) REFERENCES daily_rounds(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, customer_id) REFERENCES customers(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, product_preset_id) REFERENCES return_product_presets(workspace_id, id) ON DELETE RESTRICT
);

INSERT INTO new_daily_round_customer_packets (workspace_id, id, daily_round_id, customer_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count)
 SELECT 1, id, daily_round_id, customer_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM daily_round_customer_packets;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, daily_round_id, customer_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM daily_round_customer_packets EXCEPT SELECT id, daily_round_id, customer_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM new_daily_round_customer_packets) AND NOT EXISTS (SELECT id, daily_round_id, customer_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM new_daily_round_customer_packets EXCEPT SELECT id, daily_round_id, customer_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM daily_round_customer_packets) AND (SELECT COUNT(*) FROM new_daily_round_customer_packets)=(SELECT COUNT(*) FROM daily_round_customer_packets));

CREATE TABLE new_daily_customer_entries (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    regular_quantity_ml_snapshot INTEGER NOT NULL CHECK (regular_quantity_ml_snapshot > 0),
    undelivered_ml INTEGER NOT NULL CHECK (undelivered_ml > 0 AND undelivered_ml <= regular_quantity_ml_snapshot) CHECK (typeof(undelivered_ml) = 'integer'),
    absence_type TEXT NOT NULL CHECK (absence_type IN ('full','partial')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (daily_round_id, customer_id),
    CHECK ((absence_type = 'full' AND undelivered_ml = regular_quantity_ml_snapshot) OR (absence_type = 'partial' AND undelivered_ml < regular_quantity_ml_snapshot)),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, daily_round_id) REFERENCES daily_rounds(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, customer_id) REFERENCES customers(workspace_id, id) ON DELETE RESTRICT,
    UNIQUE(workspace_id, id)
);

INSERT INTO new_daily_customer_entries (workspace_id, id, daily_round_id, customer_id, regular_quantity_ml_snapshot, undelivered_ml, absence_type, created_at, updated_at)
 SELECT 1, id, daily_round_id, customer_id, regular_quantity_ml_snapshot, undelivered_ml, absence_type, created_at, updated_at FROM daily_customer_entries;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, daily_round_id, customer_id, regular_quantity_ml_snapshot, undelivered_ml, absence_type, created_at, updated_at FROM daily_customer_entries EXCEPT SELECT id, daily_round_id, customer_id, regular_quantity_ml_snapshot, undelivered_ml, absence_type, created_at, updated_at FROM new_daily_customer_entries) AND NOT EXISTS (SELECT id, daily_round_id, customer_id, regular_quantity_ml_snapshot, undelivered_ml, absence_type, created_at, updated_at FROM new_daily_customer_entries EXCEPT SELECT id, daily_round_id, customer_id, regular_quantity_ml_snapshot, undelivered_ml, absence_type, created_at, updated_at FROM daily_customer_entries) AND (SELECT COUNT(*) FROM new_daily_customer_entries)=(SELECT COUNT(*) FROM daily_customer_entries));

CREATE TABLE new_daily_absence_packets (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    product_preset_id INTEGER NOT NULL REFERENCES return_product_presets(id) ON DELETE RESTRICT,
    quantity_count INTEGER NOT NULL CHECK (typeof(quantity_count) = 'integer' AND quantity_count >= 1 AND quantity_count <= 1000),
    UNIQUE(daily_round_id, customer_id, product_preset_id),
    FOREIGN KEY (daily_round_id, customer_id) REFERENCES daily_customer_entries(daily_round_id, customer_id) ON DELETE RESTRICT,
    FOREIGN KEY (daily_round_id, customer_id, product_preset_id) REFERENCES daily_round_customer_packets(daily_round_id, customer_id, product_preset_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, daily_round_id) REFERENCES daily_rounds(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, customer_id) REFERENCES customers(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, product_preset_id) REFERENCES return_product_presets(workspace_id, id) ON DELETE RESTRICT
);

INSERT INTO new_daily_absence_packets (workspace_id, id, daily_round_id, customer_id, product_preset_id, quantity_count)
 SELECT 1, id, daily_round_id, customer_id, product_preset_id, quantity_count FROM daily_absence_packets;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, daily_round_id, customer_id, product_preset_id, quantity_count FROM daily_absence_packets EXCEPT SELECT id, daily_round_id, customer_id, product_preset_id, quantity_count FROM new_daily_absence_packets) AND NOT EXISTS (SELECT id, daily_round_id, customer_id, product_preset_id, quantity_count FROM new_daily_absence_packets EXCEPT SELECT id, daily_round_id, customer_id, product_preset_id, quantity_count FROM daily_absence_packets) AND (SELECT COUNT(*) FROM new_daily_absence_packets)=(SELECT COUNT(*) FROM daily_absence_packets));

CREATE TABLE new_daily_extra_sale_items (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    product_preset_id INTEGER NOT NULL REFERENCES return_product_presets(id) ON DELETE RESTRICT,
    product_name_snapshot TEXT NOT NULL,
    unit_volume_ml INTEGER NOT NULL CHECK (typeof(unit_volume_ml) = 'integer' AND unit_volume_ml >= 1 AND unit_volume_ml <= 20000),
    quantity_count INTEGER NOT NULL CHECK (typeof(quantity_count) = 'integer' AND quantity_count >= 1),
    UNIQUE(daily_round_id, product_preset_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, daily_round_id) REFERENCES daily_rounds(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, product_preset_id) REFERENCES return_product_presets(workspace_id, id) ON DELETE RESTRICT
);

INSERT INTO new_daily_extra_sale_items (workspace_id, id, daily_round_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count)
 SELECT 1, id, daily_round_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM daily_extra_sale_items;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, daily_round_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM daily_extra_sale_items EXCEPT SELECT id, daily_round_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM new_daily_extra_sale_items) AND NOT EXISTS (SELECT id, daily_round_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM new_daily_extra_sale_items EXCEPT SELECT id, daily_round_id, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM daily_extra_sale_items) AND (SELECT COUNT(*) FROM new_daily_extra_sale_items)=(SELECT COUNT(*) FROM daily_extra_sale_items));

CREATE TABLE new_daily_return_items (
    workspace_id INTEGER NOT NULL,
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    line_no INTEGER NOT NULL CHECK (line_no > 0) CHECK (typeof(line_no) = 'integer'),
    product_preset_id INTEGER NOT NULL REFERENCES return_product_presets(id) ON DELETE RESTRICT,
    product_name_snapshot TEXT NOT NULL COLLATE NOCASE CHECK (length(product_name_snapshot) BETWEEN 1 AND 60),
    unit_volume_ml INTEGER NOT NULL CHECK (unit_volume_ml > 0 AND unit_volume_ml <= 20000) CHECK (typeof(unit_volume_ml) = 'integer'),
    quantity_count INTEGER NOT NULL CHECK (quantity_count > 0 AND quantity_count <= 1000) CHECK (typeof(quantity_count) = 'integer'),
    line_total_ml INTEGER NOT NULL CHECK (line_total_ml = unit_volume_ml * quantity_count) CHECK (typeof(line_total_ml) = 'integer'),
    UNIQUE (daily_round_id, line_no),
    UNIQUE (daily_round_id, product_name_snapshot, unit_volume_ml),
    UNIQUE (daily_round_id, product_preset_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, daily_round_id) REFERENCES daily_rounds(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, product_preset_id) REFERENCES return_product_presets(workspace_id, id) ON DELETE RESTRICT
);

INSERT INTO new_daily_return_items (workspace_id, id, daily_round_id, line_no, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count, line_total_ml)
 SELECT 1, id, daily_round_id, line_no, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count, line_total_ml FROM daily_return_items;

INSERT INTO temp.tenant_migration_assert SELECT (NOT EXISTS (SELECT id, daily_round_id, line_no, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count, line_total_ml FROM daily_return_items EXCEPT SELECT id, daily_round_id, line_no, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count, line_total_ml FROM new_daily_return_items) AND NOT EXISTS (SELECT id, daily_round_id, line_no, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count, line_total_ml FROM new_daily_return_items EXCEPT SELECT id, daily_round_id, line_no, product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count, line_total_ml FROM daily_return_items) AND (SELECT COUNT(*) FROM new_daily_return_items)=(SELECT COUNT(*) FROM daily_return_items));

CREATE TABLE new_sessions (
    sid TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    data TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
);

DROP TABLE sessions;

DROP TABLE daily_return_items;

DROP TABLE daily_extra_sale_items;

DROP TABLE daily_absence_packets;

DROP TABLE daily_customer_entries;

DROP TABLE daily_round_customer_packets;

DROP TABLE daily_round_customers;

DROP TABLE daily_rounds;

DROP TABLE customer_quantity_packets;

DROP TABLE return_product_presets;

DROP TABLE customer_quantity_history;

DROP TABLE customer_active_periods;

DROP TABLE customer_territory_history;

DROP TABLE customers;

DROP TABLE territory_assignments;

DROP TABLE territories;

DROP TABLE users;

ALTER TABLE new_users RENAME TO users;

ALTER TABLE new_territories RENAME TO territories;

ALTER TABLE new_territory_assignments RENAME TO territory_assignments;

ALTER TABLE new_customers RENAME TO customers;

ALTER TABLE new_customer_territory_history RENAME TO customer_territory_history;

ALTER TABLE new_customer_active_periods RENAME TO customer_active_periods;

ALTER TABLE new_customer_quantity_history RENAME TO customer_quantity_history;

ALTER TABLE new_return_product_presets RENAME TO return_product_presets;

ALTER TABLE new_customer_quantity_packets RENAME TO customer_quantity_packets;

ALTER TABLE new_daily_rounds RENAME TO daily_rounds;

ALTER TABLE new_daily_round_customers RENAME TO daily_round_customers;

ALTER TABLE new_daily_round_customer_packets RENAME TO daily_round_customer_packets;

ALTER TABLE new_daily_customer_entries RENAME TO daily_customer_entries;

ALTER TABLE new_daily_absence_packets RENAME TO daily_absence_packets;

ALTER TABLE new_daily_extra_sale_items RENAME TO daily_extra_sale_items;

ALTER TABLE new_daily_return_items RENAME TO daily_return_items;

ALTER TABLE new_sessions RENAME TO sessions;

UPDATE sqlite_sequence SET seq=MAX(seq,COALESCE((SELECT MAX(s.seq) FROM temp.tenant_old_sequence s WHERE s.name=sqlite_sequence.name),0));
INSERT INTO sqlite_sequence(name,seq) SELECT name,MAX(seq) FROM temp.tenant_old_sequence s WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence n WHERE n.name=s.name) GROUP BY name;

CREATE UNIQUE INDEX ux_assign_open ON territory_assignments(territory_id) WHERE effective_to IS NULL;

CREATE INDEX idx_territory_assignments_2 ON territory_assignments(lineman_user_id, effective_from);

CREATE INDEX idx_territory_assignments_3 ON territory_assignments(territory_id, effective_from);

CREATE UNIQUE INDEX ux_assign_lineman_open ON territory_assignments(lineman_user_id) WHERE effective_to IS NULL;

CREATE INDEX idx_customers_1 ON customers(territory_id, active);

CREATE INDEX idx_customers_2 ON customers(name COLLATE NOCASE);

CREATE UNIQUE INDEX ux_cth_open ON customer_territory_history(customer_id) WHERE effective_to IS NULL;

CREATE INDEX idx_customer_territory_history_2 ON customer_territory_history(territory_id, effective_from);

CREATE INDEX idx_customer_territory_history_3 ON customer_territory_history(customer_id, effective_from);

CREATE UNIQUE INDEX ux_cap_open ON customer_active_periods(customer_id) WHERE active_until IS NULL;

CREATE INDEX idx_customer_active_periods_2 ON customer_active_periods(customer_id, active_from);

CREATE UNIQUE INDEX ux_qty_open ON customer_quantity_history(customer_id) WHERE effective_to IS NULL;

CREATE INDEX idx_customer_quantity_history_2 ON customer_quantity_history(customer_id, effective_from);

CREATE INDEX idx_return_product_presets_1 ON return_product_presets(workspace_id, active, sort_order);

CREATE INDEX idx_daily_rounds_1 ON daily_rounds(delivery_date);

CREATE INDEX idx_daily_rounds_2 ON daily_rounds(status, delivery_date);

CREATE INDEX idx_daily_rounds_3 ON daily_rounds(lineman_user_id, delivery_date);

CREATE INDEX idx_daily_customer_entries_1 ON daily_customer_entries(customer_id, daily_round_id);

CREATE INDEX idx_daily_return_items_1 ON daily_return_items(daily_round_id);

CREATE INDEX idx_sessions_1 ON sessions(expires_at);

CREATE INDEX idx_sessions_2 ON sessions(user_id);

CREATE UNIQUE INDEX ux_owner_workspace ON users(workspace_id) WHERE role='owner';

CREATE INDEX idx_territories_scope ON territories(workspace_id,booth_id,active);

CREATE INDEX idx_daily_rounds_scope ON daily_rounds(workspace_id,booth_id,delivery_date,status);

CREATE TRIGGER trg_workspaces_scope_immutable BEFORE UPDATE OF id ON workspaces
 WHEN NEW.id IS NOT OLD.id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: workspaces'); END;

CREATE TRIGGER trg_booths_scope_immutable BEFORE UPDATE OF id, workspace_id ON booths
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: booths'); END;

CREATE TRIGGER trg_users_scope_immutable BEFORE UPDATE OF id, workspace_id, booth_id, role ON users
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id OR NEW.booth_id IS NOT OLD.booth_id OR NEW.role IS NOT OLD.role
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: users'); END;

CREATE TRIGGER trg_territories_scope_immutable BEFORE UPDATE OF id, workspace_id, booth_id ON territories
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id OR NEW.booth_id IS NOT OLD.booth_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: territories'); END;

CREATE TRIGGER trg_territory_assignments_scope_immutable BEFORE UPDATE OF id, workspace_id, booth_id ON territory_assignments
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id OR NEW.booth_id IS NOT OLD.booth_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: territory_assignments'); END;

CREATE TRIGGER trg_customers_scope_immutable BEFORE UPDATE OF id, workspace_id ON customers
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: customers'); END;

CREATE TRIGGER trg_customer_territory_history_scope_immutable BEFORE UPDATE OF id, workspace_id ON customer_territory_history
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: customer_territory_history'); END;

CREATE TRIGGER trg_customer_active_periods_scope_immutable BEFORE UPDATE OF id, workspace_id ON customer_active_periods
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: customer_active_periods'); END;

CREATE TRIGGER trg_customer_quantity_history_scope_immutable BEFORE UPDATE OF id, workspace_id ON customer_quantity_history
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: customer_quantity_history'); END;

CREATE TRIGGER trg_return_product_presets_scope_immutable BEFORE UPDATE OF id, workspace_id ON return_product_presets
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: return_product_presets'); END;

CREATE TRIGGER trg_customer_quantity_packets_scope_immutable BEFORE UPDATE OF id, workspace_id ON customer_quantity_packets
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: customer_quantity_packets'); END;

CREATE TRIGGER trg_daily_rounds_scope_immutable BEFORE UPDATE OF id, workspace_id, booth_id, territory_id, delivery_date ON daily_rounds
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id OR NEW.booth_id IS NOT OLD.booth_id OR NEW.territory_id IS NOT OLD.territory_id OR NEW.delivery_date IS NOT OLD.delivery_date
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: daily_rounds'); END;

CREATE TRIGGER trg_daily_round_customers_scope_immutable BEFORE UPDATE OF id, workspace_id ON daily_round_customers
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: daily_round_customers'); END;

CREATE TRIGGER trg_daily_round_customer_packets_scope_immutable BEFORE UPDATE OF id, workspace_id ON daily_round_customer_packets
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: daily_round_customer_packets'); END;

CREATE TRIGGER trg_daily_customer_entries_scope_immutable BEFORE UPDATE OF id, workspace_id ON daily_customer_entries
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: daily_customer_entries'); END;

CREATE TRIGGER trg_daily_absence_packets_scope_immutable BEFORE UPDATE OF id, workspace_id ON daily_absence_packets
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: daily_absence_packets'); END;

CREATE TRIGGER trg_daily_extra_sale_items_scope_immutable BEFORE UPDATE OF id, workspace_id ON daily_extra_sale_items
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: daily_extra_sale_items'); END;

CREATE TRIGGER trg_daily_return_items_scope_immutable BEFORE UPDATE OF id, workspace_id ON daily_return_items
 WHEN NEW.id IS NOT OLD.id OR NEW.workspace_id IS NOT OLD.workspace_id
 BEGIN SELECT RAISE(ABORT,'Immutable ownership: daily_return_items'); END;

DROP TABLE temp.tenant_old_sequence;

DROP TABLE temp.tenant_migration_assert;
