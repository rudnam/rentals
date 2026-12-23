-- The schema, in SQLite's dialect. Timestamps are UTC text in DATETIME
-- columns (written from Go with db.Now()), which sort and compare as times.

CREATE TABLE users (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    email             TEXT NOT NULL UNIQUE,
    -- Empty for people who only sign in with Google: no password matches it.
    password_hash     TEXT NOT NULL,
    -- Google's stable ID for the person; NULL until they first sign in with Google.
    google_sub        TEXT UNIQUE,
    -- Set once the person has shown they receive mail at the address: by
    -- opening the link we sent, or by signing in with Google.
    email_verified_at DATETIME,
    -- Demo accounts ("Try the demo") end here and are then deleted with
    -- everything in them. NULL for everyone else.
    demo_expires_at   DATETIME,
    created_at        DATETIME NOT NULL
);
CREATE INDEX users_demo_expires_at_idx ON users (demo_expires_at) WHERE demo_expires_at IS NOT NULL;

-- Only a SHA-256 hash of each session token is stored; the token itself
-- lives in the user's cookie (or the Android app).
CREATE TABLE sessions (
    token_hash BLOB PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

-- Links sent by email to confirm an address. Only a SHA-256 hash of each
-- token is stored.
CREATE TABLE email_tokens (
    token_hash BLOB PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    email      TEXT NOT NULL, -- the address the link was sent to
    expires_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL
);
CREATE INDEX email_tokens_user_id_idx ON email_tokens (user_id);

-- Resetting a forgotten password: a link sent by email, single use, for an
-- hour. A link stops working if the account's email changes.
CREATE TABLE password_tokens (
    token_hash BLOB PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    email      TEXT NOT NULL, -- the address the link was sent to
    expires_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL
);
CREATE INDEX password_tokens_user_id_idx ON password_tokens (user_id);

-- Signing in to an Android app with Google (internal/account/app.go): the
-- phone's browser hands the app a one-time code, which it trades, with the
-- secret whose hash (challenge) it sent first, for a session token.
CREATE TABLE app_codes (
    code_hash  BLOB PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    challenge  BLOB NOT NULL,
    expires_at DATETIME NOT NULL
);
CREATE INDEX app_codes_user_id_idx ON app_codes (user_id);

-- Rental units across Bagong Anyo and other properties.
CREATE TABLE units (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    code            TEXT NOT NULL,
    property_group  TEXT NOT NULL, -- 'ba-water' | 'ba-rent' | 'lh' | 'dma' | 'gp-eton'
    has_water_meter INTEGER NOT NULL DEFAULT 0,
    base_rent       REAL NOT NULL DEFAULT 0,
    parking_fee     REAL NOT NULL DEFAULT 0,
    move_in_date    TEXT NOT NULL DEFAULT '',
    deposit_note    TEXT NOT NULL DEFAULT '',
    notes           TEXT NOT NULL DEFAULT '',
    sort_order      INTEGER NOT NULL DEFAULT 0,
    created_at      DATETIME NOT NULL
);
CREATE INDEX units_user_id_idx ON units (user_id, sort_order, id);

-- Monthly water billing periods for Bagong Anyo sub-metered units.
CREATE TABLE billing_periods (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    label        TEXT NOT NULL,
    cut_off_date TEXT NOT NULL DEFAULT '',
    mw_1a_cum    REAL NOT NULL DEFAULT 0,
    mw_1a_amount REAL NOT NULL DEFAULT 0,
    mw_2a_cum    REAL NOT NULL DEFAULT 0,
    mw_2a_amount REAL NOT NULL DEFAULT 0,
    mw_3a_cum    REAL NOT NULL DEFAULT 0,
    mw_3a_amount REAL NOT NULL DEFAULT 0,
    mw_4a_cum    REAL NOT NULL DEFAULT 0,
    mw_4a_amount REAL NOT NULL DEFAULT 0,
    created_at   DATETIME NOT NULL
);
CREATE INDEX billing_periods_user_id_idx ON billing_periods (user_id, id DESC);

-- In-house water sub-meter readings per billing period.
CREATE TABLE water_readings (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    period_id       INTEGER NOT NULL REFERENCES billing_periods (id) ON DELETE CASCADE,
    unit_id         INTEGER NOT NULL REFERENCES units (id) ON DELETE CASCADE,
    prev_reading    REAL NOT NULL DEFAULT 0,
    present_reading REAL NOT NULL DEFAULT 0,
    paid_date       TEXT NOT NULL DEFAULT '',
    paid_amount     REAL NOT NULL DEFAULT 0,
    UNIQUE (period_id, unit_id)
);
CREATE INDEX water_readings_period_idx ON water_readings (user_id, period_id);

-- Latest / recorded rent payments per unit.
CREATE TABLE rent_payments (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    unit_id      INTEGER NOT NULL REFERENCES units (id) ON DELETE CASCADE,
    period_label TEXT NOT NULL DEFAULT '',
    paid_date    TEXT NOT NULL DEFAULT '',
    paid_amount  REAL NOT NULL DEFAULT 0,
    note         TEXT NOT NULL DEFAULT '',
    updated_at   DATETIME NOT NULL
);
CREATE INDEX rent_payments_user_id_idx ON rent_payments (user_id, unit_id, id DESC);

-- Unpaid water bills and overdue rent months per unit.
CREATE TABLE overdue_items (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    unit_id      INTEGER NOT NULL REFERENCES units (id) ON DELETE CASCADE,
    kind         TEXT NOT NULL, -- 'water' | 'rent'
    period_label TEXT NOT NULL,
    amount       REAL NOT NULL DEFAULT 0,
    note         TEXT NOT NULL DEFAULT '',
    paid_at      DATETIME,
    created_at   DATETIME NOT NULL
);
CREATE INDEX overdue_items_user_id_idx ON overdue_items (user_id, unit_id, paid_at);
