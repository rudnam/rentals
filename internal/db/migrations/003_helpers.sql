-- People an owner lets open their records, by email address: the person may
-- not have an account yet. It counts once their account has shown it receives
-- mail there (users.email_verified_at).
CREATE TABLE helpers (
    owner_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    email      TEXT NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (owner_id, email)
);
CREATE INDEX helpers_email_idx ON helpers (email);
