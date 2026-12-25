-- What each edit of the records changed, and who made it: written with the
-- edit, and never changed after. Names are as they were then, so an entry
-- still reads right once its unit, or the account that made it, is gone.
CREATE TABLE changes (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id  INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    made_at  DATETIME NOT NULL,
    made_by  TEXT NOT NULL, -- an email address
    what     TEXT NOT NULL, -- 'payment', 'unit', ... (rentals/changes.go)
    action   TEXT NOT NULL, -- 'added', 'changed', 'removed' or 'restored'
    unit     TEXT NOT NULL DEFAULT '',
    name     TEXT NOT NULL DEFAULT '',
    fields   TEXT NOT NULL  -- JSON: [{field, from, to}]
);
CREATE INDEX changes_user_id_idx ON changes (user_id, id);
