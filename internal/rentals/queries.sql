-- name: ListUnits :many
SELECT id, code, property_group, has_water_meter, base_rent, parking_fee, move_in_date, deposit_note, notes, sort_order, created_at
FROM units
WHERE user_id = sqlc.arg(user_id)
ORDER BY sort_order ASC, id ASC;

-- name: CreateUnit :one
INSERT INTO units (user_id, code, property_group, has_water_meter, base_rent, parking_fee, move_in_date, deposit_note, notes, sort_order, created_at)
VALUES (
    sqlc.arg(user_id), sqlc.arg(code), sqlc.arg(property_group), sqlc.arg(has_water_meter),
    sqlc.arg(base_rent), sqlc.arg(parking_fee), sqlc.arg(move_in_date), sqlc.arg(deposit_note),
    sqlc.arg(notes), sqlc.arg(sort_order), sqlc.arg(created_at)
)
RETURNING id;

-- name: UpdateUnit :execrows
UPDATE units
SET code = sqlc.arg(code),
    property_group = sqlc.arg(property_group),
    has_water_meter = sqlc.arg(has_water_meter),
    base_rent = sqlc.arg(base_rent),
    parking_fee = sqlc.arg(parking_fee),
    move_in_date = sqlc.arg(move_in_date),
    deposit_note = sqlc.arg(deposit_note),
    notes = sqlc.arg(notes)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: ListBillingPeriods :many
SELECT id, label, cut_off_date, mw_1a_cum, mw_1a_amount, mw_2a_cum, mw_2a_amount, mw_3a_cum, mw_3a_amount, mw_4a_cum, mw_4a_amount, created_at
FROM billing_periods
WHERE user_id = sqlc.arg(user_id)
ORDER BY id DESC;

-- name: CreateBillingPeriod :one
INSERT INTO billing_periods (
    user_id, label, cut_off_date,
    mw_1a_cum, mw_1a_amount, mw_2a_cum, mw_2a_amount,
    mw_3a_cum, mw_3a_amount, mw_4a_cum, mw_4a_amount, created_at
)
VALUES (
    sqlc.arg(user_id), sqlc.arg(label), sqlc.arg(cut_off_date),
    sqlc.arg(mw_1a_cum), sqlc.arg(mw_1a_amount), sqlc.arg(mw_2a_cum), sqlc.arg(mw_2a_amount),
    sqlc.arg(mw_3a_cum), sqlc.arg(mw_3a_amount), sqlc.arg(mw_4a_cum), sqlc.arg(mw_4a_amount), sqlc.arg(created_at)
)
RETURNING id;

-- name: UpdateBillingPeriod :execrows
UPDATE billing_periods
SET label = sqlc.arg(label),
    cut_off_date = sqlc.arg(cut_off_date),
    mw_1a_cum = sqlc.arg(mw_1a_cum),
    mw_1a_amount = sqlc.arg(mw_1a_amount),
    mw_2a_cum = sqlc.arg(mw_2a_cum),
    mw_2a_amount = sqlc.arg(mw_2a_amount),
    mw_3a_cum = sqlc.arg(mw_3a_cum),
    mw_3a_amount = sqlc.arg(mw_3a_amount),
    mw_4a_cum = sqlc.arg(mw_4a_cum),
    mw_4a_amount = sqlc.arg(mw_4a_amount)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: ListWaterReadingsByPeriod :many
SELECT id, period_id, unit_id, prev_reading, present_reading, paid_date, paid_amount
FROM water_readings
WHERE user_id = sqlc.arg(user_id) AND period_id = sqlc.arg(period_id)
ORDER BY id ASC;

-- name: CreateWaterReading :one
INSERT INTO water_readings (user_id, period_id, unit_id, prev_reading, present_reading, paid_date, paid_amount)
VALUES (
    sqlc.arg(user_id), sqlc.arg(period_id), sqlc.arg(unit_id),
    sqlc.arg(prev_reading), sqlc.arg(present_reading), sqlc.arg(paid_date), sqlc.arg(paid_amount)
)
ON CONFLICT (period_id, unit_id) DO UPDATE SET
    prev_reading = excluded.prev_reading,
    present_reading = excluded.present_reading,
    paid_date = excluded.paid_date,
    paid_amount = excluded.paid_amount
RETURNING id;

-- name: UpdateWaterReading :execrows
UPDATE water_readings
SET prev_reading = sqlc.arg(prev_reading),
    present_reading = sqlc.arg(present_reading),
    paid_date = sqlc.arg(paid_date),
    paid_amount = sqlc.arg(paid_amount)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: ListRentPayments :many
SELECT id, unit_id, period_label, paid_date, paid_amount, note, updated_at
FROM rent_payments
WHERE user_id = sqlc.arg(user_id)
ORDER BY id DESC;

-- name: CreateRentPayment :one
INSERT INTO rent_payments (user_id, unit_id, period_label, paid_date, paid_amount, note, updated_at)
VALUES (
    sqlc.arg(user_id), sqlc.arg(unit_id), sqlc.arg(period_label),
    sqlc.arg(paid_date), sqlc.arg(paid_amount), sqlc.arg(note), sqlc.arg(updated_at)
)
RETURNING id;

-- name: UnitBelongsToUser :one
SELECT COUNT(*)
FROM units
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: ListUnpaidOverdueItems :many
SELECT id, unit_id, kind, period_label, amount, note, paid_at, created_at
FROM overdue_items
WHERE user_id = sqlc.arg(user_id) AND paid_at IS NULL
ORDER BY id ASC;

-- name: CreateOverdueItem :one
INSERT INTO overdue_items (user_id, unit_id, kind, period_label, amount, note, created_at)
VALUES (
    sqlc.arg(user_id), sqlc.arg(unit_id), sqlc.arg(kind),
    sqlc.arg(period_label), sqlc.arg(amount), sqlc.arg(note), sqlc.arg(created_at)
)
RETURNING id;

-- name: MarkOverduePaid :execrows
UPDATE overdue_items
SET paid_at = sqlc.arg(paid_at)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: MarkOverdueUnpaid :execrows
UPDATE overdue_items
SET paid_at = NULL
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);
