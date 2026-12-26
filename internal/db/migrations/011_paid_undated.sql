-- What was paid without a record of it, as a spreadsheet can say: it stays
-- paid, whatever payments are recorded for it later.
ALTER TABLE overdue_items ADD COLUMN settled INTEGER NOT NULL DEFAULT 0;

UPDATE overdue_items SET settled = 1
WHERE paid_at IS NOT NULL
  AND amount - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.overdue_id = overdue_items.id), 0) >= 1;
