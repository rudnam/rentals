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

-- The example feature (internal/notes). When you remove it before your first
-- deploy, delete this table too; after a deploy, add a migration that drops it.
CREATE TABLE notes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    body       TEXT NOT NULL,
    created_at DATETIME NOT NULL
);
CREATE INDEX notes_user_id_idx ON notes (user_id, created_at DESC);
