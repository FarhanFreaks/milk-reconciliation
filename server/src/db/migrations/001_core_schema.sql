-- DairyTrack v0.7.7-r2 | STEP-007 | Core schema
-- Source: specification sections 8 and 26; JSON database_entities.
-- schema_migrations is managed by migrate.js.
-- No demo data, transaction commands or destructive statements in this file.

-- users: Owner and deliveryman login accounts. Deliveryman identity on historical rounds is preserved because accounts are deactivated, never deleted.
CREATE TABLE users (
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
    updated_at TEXT NOT NULL
);

-- territories: Stable delivery area; the unit around which customers, assignments and daily rounds are organised (BR-001).
CREATE TABLE territories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(name) BETWEEN 1 AND 60),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- territory_assignments: Which deliveryman operates a territory over which dates. Reassignment closes the old row and opens a new one (BR-001/002).
CREATE TABLE territory_assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    territory_id INTEGER NOT NULL REFERENCES territories(id) ON DELETE RESTRICT,
    lineman_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    effective_from TEXT NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    effective_to TEXT NULL CHECK (effective_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL,
    CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE UNIQUE INDEX ux_assign_open ON territory_assignments(territory_id) WHERE effective_to IS NULL;
CREATE INDEX idx_territory_assignments_2 ON territory_assignments(lineman_user_id, effective_from);
CREATE INDEX idx_territory_assignments_3 ON territory_assignments(territory_id, effective_from);
CREATE UNIQUE INDEX ux_assign_lineman_open ON territory_assignments(lineman_user_id) WHERE effective_to IS NULL;

-- customers: Customer identity and the latest territory. Service periods are in customer_active_periods, territory membership over time in customer_territory_history, regular quantity in customer_quantity_history.
CREATE TABLE customers (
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
    CHECK (active_until IS NULL OR active_until >= active_from)
);
CREATE INDEX idx_customers_1 ON customers(territory_id, active);
CREATE INDEX idx_customers_2 ON customers(name COLLATE NOCASE);

-- customer_territory_history: Effective-dated territory membership of a customer (BR-022). Source of truth for which territory a customer belongs to on any date.
CREATE TABLE customer_territory_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    territory_id INTEGER NOT NULL REFERENCES territories(id) ON DELETE RESTRICT,
    effective_from TEXT NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    effective_to TEXT NULL CHECK (effective_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL,
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
    UNIQUE(customer_id, effective_from)
);
CREATE UNIQUE INDEX ux_cth_open ON customer_territory_history(customer_id) WHERE effective_to IS NULL;
CREATE INDEX idx_customer_territory_history_2 ON customer_territory_history(territory_id, effective_from);
CREATE INDEX idx_customer_territory_history_3 ON customer_territory_history(customer_id, effective_from);

-- customer_active_periods: Each continuous period of service of a customer. Deactivation closes a period; reactivation opens a new one on the same customer record (BR-016, BR-023).
CREATE TABLE customer_active_periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    active_from TEXT NOT NULL CHECK (active_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    active_until TEXT NULL CHECK (active_until GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL,
    CHECK (active_until IS NULL OR active_until >= active_from),
    UNIQUE(customer_id, active_from)
);
CREATE UNIQUE INDEX ux_cap_open ON customer_active_periods(customer_id) WHERE active_until IS NULL;
CREATE INDEX idx_customer_active_periods_2 ON customer_active_periods(customer_id, active_from);

-- customer_quantity_history: Effective-dated regular packet composition parent, calculated quantity_ml; child rows mandatory for new history; legacy unknown split when no children.
CREATE TABLE customer_quantity_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    quantity_ml INTEGER NOT NULL CHECK (quantity_ml > 0 AND quantity_ml <= 100000) CHECK (typeof(quantity_ml) = 'integer'),
    composition_mode TEXT NOT NULL DEFAULT 'legacy' CHECK (composition_mode IN ('legacy','packets')),
    effective_from TEXT NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    effective_to TEXT NULL CHECK (effective_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT NOT NULL,
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
    UNIQUE(customer_id, effective_from)
);
CREATE UNIQUE INDEX ux_qty_open ON customer_quantity_history(customer_id) WHERE effective_to IS NULL;
CREATE INDEX idx_customer_quantity_history_2 ON customer_quantity_history(customer_id, effective_from);

-- return_product_presets: Shared product/pack catalogue for customer requirements, absences, extra sales and actual returns (table name retained).
CREATE TABLE return_product_presets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_name TEXT NOT NULL COLLATE NOCASE CHECK (length(product_name) BETWEEN 1 AND 60),
    pack_size_ml INTEGER NOT NULL CHECK (pack_size_ml > 0 AND pack_size_ml <= 20000) CHECK (typeof(pack_size_ml) = 'integer'),
    sort_order INTEGER NOT NULL DEFAULT 0 CHECK (typeof(sort_order) = 'integer'),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at TEXT NOT NULL,
    retired_at TEXT NULL,
    retired_by_user_id INTEGER NULL REFERENCES users(id) ON DELETE RESTRICT,
    UNIQUE (product_name, pack_size_ml)
);
CREATE INDEX idx_return_product_presets_1 ON return_product_presets(active, sort_order);

-- customer_quantity_packets: Immutable product-size/count lines of an effective-dated customer requirement.
CREATE TABLE customer_quantity_packets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quantity_history_id INTEGER NOT NULL REFERENCES customer_quantity_history(id) ON DELETE RESTRICT,
    product_preset_id INTEGER NOT NULL REFERENCES return_product_presets(id) ON DELETE RESTRICT,
    product_name_snapshot TEXT NOT NULL,
    unit_volume_ml INTEGER NOT NULL CHECK (typeof(unit_volume_ml) = 'integer' AND unit_volume_ml >= 1 AND unit_volume_ml <= 20000),
    quantity_count INTEGER NOT NULL CHECK (typeof(quantity_count) = 'integer' AND quantity_count >= 1 AND quantity_count <= 1000),
    UNIQUE(quantity_history_id, product_preset_id)
);

-- daily_rounds: One territory delivery record per date: lifecycle state, allocation, extra sale, expected/actual return and reconciliation.
CREATE TABLE daily_rounds (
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
    CHECK (reconciliation_status <> 'mismatch' OR (difference_ml IS NOT NULL AND difference_ml <> 0))
);
CREATE INDEX idx_daily_rounds_1 ON daily_rounds(delivery_date);
CREATE INDEX idx_daily_rounds_2 ON daily_rounds(status, delivery_date);
CREATE INDEX idx_daily_rounds_3 ON daily_rounds(lineman_user_id, delivery_date);

-- daily_round_customers: Full eligible customer roster snapshot, including unmarked customers.
CREATE TABLE daily_round_customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    quantity_history_id INTEGER NOT NULL REFERENCES customer_quantity_history(id) ON DELETE RESTRICT,
    regular_quantity_ml_snapshot INTEGER NOT NULL CHECK (typeof(regular_quantity_ml_snapshot) = 'integer' AND regular_quantity_ml_snapshot >= 1 AND regular_quantity_ml_snapshot <= 100000),
    UNIQUE(daily_round_id, customer_id)
);

-- daily_round_customer_packets: Original required packet count per customer in exact round.
CREATE TABLE daily_round_customer_packets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    product_preset_id INTEGER NOT NULL REFERENCES return_product_presets(id) ON DELETE RESTRICT,
    product_name_snapshot TEXT NOT NULL,
    unit_volume_ml INTEGER NOT NULL CHECK (typeof(unit_volume_ml) = 'integer' AND unit_volume_ml >= 1 AND unit_volume_ml <= 20000),
    quantity_count INTEGER NOT NULL CHECK (typeof(quantity_count) = 'integer' AND quantity_count >= 1 AND quantity_count <= 1000),
    UNIQUE(daily_round_id, customer_id, product_preset_id),
    FOREIGN KEY (daily_round_id, customer_id) REFERENCES daily_round_customers(daily_round_id, customer_id) ON DELETE RESTRICT
);

-- daily_customer_entries: Absence-only rows: exists only for customers who were fully or partially undelivered on a round (BR-007). Packet-mode parent totals derived from daily_absence_packets; legacy aggregates preserved.
CREATE TABLE daily_customer_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    regular_quantity_ml_snapshot INTEGER NOT NULL CHECK (regular_quantity_ml_snapshot > 0),
    undelivered_ml INTEGER NOT NULL CHECK (undelivered_ml > 0 AND undelivered_ml <= regular_quantity_ml_snapshot) CHECK (typeof(undelivered_ml) = 'integer'),
    absence_type TEXT NOT NULL CHECK (absence_type IN ('full','partial')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (daily_round_id, customer_id),
    CHECK ((absence_type = 'full' AND undelivered_ml = regular_quantity_ml_snapshot) OR (absence_type = 'partial' AND undelivered_ml < regular_quantity_ml_snapshot))
);
CREATE INDEX idx_daily_customer_entries_1 ON daily_customer_entries(customer_id, daily_round_id);

-- daily_absence_packets: Positive undelivered packet counts per absence, using exact round/customer/preset snapshot.
CREATE TABLE daily_absence_packets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    product_preset_id INTEGER NOT NULL REFERENCES return_product_presets(id) ON DELETE RESTRICT,
    quantity_count INTEGER NOT NULL CHECK (typeof(quantity_count) = 'integer' AND quantity_count >= 1 AND quantity_count <= 1000),
    UNIQUE(daily_round_id, customer_id, product_preset_id),
    FOREIGN KEY (daily_round_id, customer_id) REFERENCES daily_customer_entries(daily_round_id, customer_id) ON DELETE RESTRICT,
    FOREIGN KEY (daily_round_id, customer_id, product_preset_id) REFERENCES daily_round_customer_packets(daily_round_id, customer_id, product_preset_id) ON DELETE RESTRICT
);

-- daily_extra_sale_items: One aggregate packet breakdown per round, not individual sales.
CREATE TABLE daily_extra_sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    daily_round_id INTEGER NOT NULL REFERENCES daily_rounds(id) ON DELETE RESTRICT,
    product_preset_id INTEGER NOT NULL REFERENCES return_product_presets(id) ON DELETE RESTRICT,
    product_name_snapshot TEXT NOT NULL,
    unit_volume_ml INTEGER NOT NULL CHECK (typeof(unit_volume_ml) = 'integer' AND unit_volume_ml >= 1 AND unit_volume_ml <= 20000),
    quantity_count INTEGER NOT NULL CHECK (typeof(quantity_count) = 'integer' AND quantity_count >= 1),
    UNIQUE(daily_round_id, product_preset_id)
);

-- daily_return_items: Product-wise returned milk lines for a round (BR-011, FR-025).
CREATE TABLE daily_return_items (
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
    UNIQUE (daily_round_id, product_preset_id)
);
CREATE INDEX idx_daily_return_items_1 ON daily_return_items(daily_round_id);

-- sessions: Server-side session store so logout and account disabling take effect immediately (RTI-10). Managed by the session library; not accessed by business code.
CREATE TABLE sessions (
    sid TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    data TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_1 ON sessions(expires_at);
CREATE INDEX idx_sessions_2 ON sessions(user_id);

