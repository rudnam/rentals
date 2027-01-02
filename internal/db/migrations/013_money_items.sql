-- Income and expenses typed in by hand, such as a pension or repairs. Rent,
-- water payments and water bills aren't here: Money adds those by itself.
CREATE TABLE money_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        TEXT    NOT NULL CHECK (kind IN ('income', 'expense')),
    name        TEXT    NOT NULL,
    amount      REAL    NOT NULL,
    happened_on TEXT    NOT NULL,             -- YYYY-MM-DD; the first time, when monthly
    monthly     INTEGER NOT NULL DEFAULT 0,
    last_month  TEXT    NOT NULL DEFAULT '',  -- YYYY-MM of the last time, or empty while it goes on
    note        TEXT    NOT NULL DEFAULT '',
    created_at  TEXT    NOT NULL
);
CREATE INDEX money_items_user ON money_items(user_id);
