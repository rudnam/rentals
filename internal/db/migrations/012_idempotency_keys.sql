-- Keys sent with offline-synced changes so retrying a request after a dropped
-- connection never applies the same change twice.
CREATE TABLE idempotency_keys (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key        TEXT    NOT NULL,
    created_at TEXT    NOT NULL,
    PRIMARY KEY (user_id, key)
);
