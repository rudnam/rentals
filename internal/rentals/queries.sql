-- Reading the whole book. Lists are in the order they were added.

-- name: GetWaterProvider :one
SELECT water_provider FROM rental_settings WHERE user_id = sqlc.arg(user_id);

-- name: ListProperties :many
SELECT id, name FROM properties WHERE user_id = sqlc.arg(user_id) ORDER BY id;

-- name: ListUnits :many
SELECT id, code, property_id, section, water, base_rent, parking_fee, extra_label, notes, removed_period_id, short_stays
FROM units
WHERE user_id = sqlc.arg(user_id)
ORDER BY sort_order, id;

-- name: ListTenancies :many
SELECT id, unit_id, moved_in, moved_out, deposit, start_period_id, start_usage, first_rent, end_period_id, end_reading, deposit_due, leaving_on
FROM tenancies
WHERE user_id = sqlc.arg(user_id)
ORDER BY id;

-- name: ListPeriods :many
SELECT id, label, starts_on, ends_on, cut_off_date, slips_printed
FROM billing_periods
WHERE user_id = sqlc.arg(user_id)
ORDER BY id;

-- name: ListWaterBills :many
SELECT id, period_id, name, usage, amount
FROM water_bills
WHERE user_id = sqlc.arg(user_id)
ORDER BY id;

-- name: ListUnitMonths :many
SELECT id, period_id, unit_id, tenancy_id, previous_reading, present_reading, replaced_usage, water, rent, extra, short_stays
FROM unit_months
WHERE user_id = sqlc.arg(user_id)
ORDER BY id;

-- name: ListOverdueItems :many
SELECT id, unit_id, tenancy_id, kind, period_label, amount, note, charge_period_id, origin, paid_at, settled
FROM overdue_items
WHERE user_id = sqlc.arg(user_id)
ORDER BY id;

-- name: ListPayments :many
SELECT id, unit_id, period_id, tenancy_id, overdue_id, kind, amount, paid_on, note, paid_with
FROM payments
WHERE user_id = sqlc.arg(user_id)
ORDER BY id;

-- name: ListMoneyItems :many
SELECT id, kind, name, amount, happened_on, monthly, last_month, note
FROM money_items
WHERE user_id = sqlc.arg(user_id)
ORDER BY id;

-- Settings.

-- name: SetWaterProvider :exec
INSERT INTO rental_settings (user_id, water_provider)
VALUES (sqlc.arg(user_id), sqlc.arg(water_provider))
ON CONFLICT (user_id) DO UPDATE SET water_provider = excluded.water_provider;

-- name: CreateProperty :one
INSERT INTO properties (user_id, name, created_at)
VALUES (sqlc.arg(user_id), sqlc.arg(name), sqlc.arg(created_at))
RETURNING id;

-- name: UpdateProperty :exec
UPDATE properties SET name = sqlc.arg(name) WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: DeleteProperty :exec
DELETE FROM properties WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- Units and tenants. property_group is only for the previous release.

-- name: CreateUnit :one
INSERT INTO units (user_id, code, property_group, property_id, section, water, base_rent, parking_fee, extra_label, notes, short_stays, sort_order, created_at)
VALUES (
    sqlc.arg(user_id), sqlc.arg(code), '', sqlc.arg(property_id), sqlc.arg(section), sqlc.arg(water),
    sqlc.arg(base_rent), sqlc.arg(parking_fee), sqlc.arg(extra_label), sqlc.arg(notes),
    sqlc.arg(short_stays), sqlc.arg(sort_order), sqlc.arg(created_at)
)
RETURNING id;

-- name: UpdateUnit :exec
UPDATE units
SET code = sqlc.arg(code),
    property_id = sqlc.arg(property_id),
    section = sqlc.arg(section),
    water = sqlc.arg(water),
    base_rent = sqlc.arg(base_rent),
    parking_fee = sqlc.arg(parking_fee),
    extra_label = sqlc.arg(extra_label),
    notes = sqlc.arg(notes),
    short_stays = sqlc.arg(short_stays)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: SetUnitRent :exec
UPDATE units
SET base_rent = sqlc.arg(base_rent), parking_fee = sqlc.arg(parking_fee), extra_label = sqlc.arg(extra_label)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: SetUnitRemoved :exec
UPDATE units SET removed_period_id = sqlc.arg(removed_period_id) WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: CreateTenancy :one
INSERT INTO tenancies (user_id, unit_id, moved_in, deposit, deposit_due, start_period_id, start_usage, first_rent)
VALUES (
    sqlc.arg(user_id), sqlc.arg(unit_id), sqlc.arg(moved_in), sqlc.arg(deposit), sqlc.arg(deposit_due),
    sqlc.arg(start_period_id), sqlc.arg(start_usage), sqlc.arg(first_rent)
)
RETURNING id;

-- name: UpdateTenancy :exec
UPDATE tenancies
SET moved_in = sqlc.arg(moved_in), leaving_on = sqlc.arg(leaving_on), deposit = sqlc.arg(deposit), deposit_due = sqlc.arg(deposit_due)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: SetMovedOut :exec
UPDATE tenancies SET moved_out = sqlc.arg(moved_out), end_period_id = sqlc.arg(end_period_id), end_reading = sqlc.arg(end_reading) WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: DeleteTenancy :exec
DELETE FROM tenancies WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- Months.

-- name: CreatePeriod :one
INSERT INTO billing_periods (user_id, label, starts_on, ends_on, cut_off_date, created_at)
VALUES (sqlc.arg(user_id), sqlc.arg(label), sqlc.arg(starts_on), sqlc.arg(ends_on), sqlc.arg(cut_off_date), sqlc.arg(created_at))
RETURNING id;

-- name: UpdatePeriod :exec
UPDATE billing_periods
SET label = sqlc.arg(label), starts_on = sqlc.arg(starts_on), ends_on = sqlc.arg(ends_on), cut_off_date = sqlc.arg(cut_off_date)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: SetSlipsPrinted :exec
UPDATE billing_periods SET slips_printed = 1 WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: DeletePeriod :exec
DELETE FROM billing_periods WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: CreateWaterBill :exec
INSERT INTO water_bills (user_id, period_id, name, usage, amount)
VALUES (sqlc.arg(user_id), sqlc.arg(period_id), sqlc.arg(name), sqlc.arg(usage), sqlc.arg(amount));

-- name: DeleteWaterBills :exec
DELETE FROM water_bills WHERE period_id = sqlc.arg(period_id) AND user_id = sqlc.arg(user_id);

-- name: CreateUnitMonth :exec
INSERT INTO unit_months (user_id, period_id, unit_id, tenancy_id, previous_reading, present_reading, water, rent, extra, short_stays)
VALUES (
    sqlc.arg(user_id), sqlc.arg(period_id), sqlc.arg(unit_id), sqlc.arg(tenancy_id), sqlc.arg(previous_reading),
    sqlc.arg(present_reading), sqlc.arg(water), sqlc.arg(rent), sqlc.arg(extra), sqlc.arg(short_stays)
);

-- name: SetReading :exec
UPDATE unit_months
SET previous_reading = sqlc.arg(previous_reading), present_reading = sqlc.arg(present_reading), replaced_usage = sqlc.arg(replaced_usage)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: SetUnitMonthTerms :exec
UPDATE unit_months
SET tenancy_id = sqlc.arg(tenancy_id), water = sqlc.arg(water), rent = sqlc.arg(rent), extra = sqlc.arg(extra), short_stays = sqlc.arg(short_stays)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- Overdue items and payments.

-- name: CreateOverdueItem :exec
INSERT INTO overdue_items (user_id, unit_id, tenancy_id, kind, period_label, amount, note, charge_period_id, origin, created_at)
VALUES (
    sqlc.arg(user_id), sqlc.arg(unit_id), sqlc.arg(tenancy_id), sqlc.arg(kind), sqlc.arg(period_label),
    sqlc.arg(amount), sqlc.arg(note), sqlc.arg(charge_period_id), sqlc.arg(origin), sqlc.arg(created_at)
);

-- name: UpdateOverdueItem :exec
UPDATE overdue_items
SET kind = sqlc.arg(kind), period_label = sqlc.arg(period_label), amount = sqlc.arg(amount), note = sqlc.arg(note), settled = 0
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: SetOverduePaidAt :exec
UPDATE overdue_items SET paid_at = sqlc.arg(paid_at) WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: SettleOverdueItem :exec
UPDATE overdue_items SET paid_at = sqlc.arg(paid_at), settled = 1 WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: DeleteOverdueItem :exec
DELETE FROM overdue_items WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: CreatePayment :one
INSERT INTO payments (user_id, unit_id, period_id, tenancy_id, overdue_id, kind, amount, paid_on, note, paid_with, created_at)
VALUES (
    sqlc.arg(user_id), sqlc.arg(unit_id), sqlc.arg(period_id), sqlc.arg(tenancy_id), sqlc.arg(overdue_id),
    sqlc.arg(kind), sqlc.arg(amount), sqlc.arg(paid_on), sqlc.arg(note), sqlc.arg(paid_with), sqlc.arg(created_at)
)
RETURNING id;

-- name: UpdatePayment :exec
UPDATE payments SET period_id = sqlc.arg(period_id), amount = sqlc.arg(amount), paid_on = sqlc.arg(paid_on), note = sqlc.arg(note) WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: DeletePayment :exec
DELETE FROM payments WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- Income and expenses typed in by hand.

-- name: CreateMoneyItem :exec
INSERT INTO money_items (user_id, kind, name, amount, happened_on, monthly, last_month, note, created_at)
VALUES (
    sqlc.arg(user_id), sqlc.arg(kind), sqlc.arg(name), sqlc.arg(amount), sqlc.arg(happened_on),
    sqlc.arg(monthly), sqlc.arg(last_month), sqlc.arg(note), sqlc.arg(created_at)
);

-- name: UpdateMoneyItem :exec
UPDATE money_items
SET kind = sqlc.arg(kind), name = sqlc.arg(name), amount = sqlc.arg(amount), happened_on = sqlc.arg(happened_on),
    monthly = sqlc.arg(monthly), last_month = sqlc.arg(last_month), note = sqlc.arg(note)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: DeleteMoneyItem :exec
DELETE FROM money_items WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- The history of changes.

-- name: CreateChange :exec
INSERT INTO changes (user_id, made_at, made_by, what, action, unit, name, fields)
VALUES (
    sqlc.arg(user_id), sqlc.arg(made_at), sqlc.arg(made_by), sqlc.arg(what), sqlc.arg(action),
    sqlc.arg(unit), sqlc.arg(name), sqlc.arg(fields)
);

-- name: ListChanges :many
SELECT id, made_at, made_by, what, action, unit, name, fields
FROM changes
WHERE user_id = sqlc.arg(user_id) AND id < sqlc.arg(before) AND LOWER(unit) LIKE sqlc.arg(unit)
ORDER BY id DESC
LIMIT sqlc.arg(most);

-- name: ClaimIdempotencyKey :execrows
INSERT INTO idempotency_keys (user_id, key, created_at)
VALUES (sqlc.arg(user_id), sqlc.arg(key), sqlc.arg(created_at))
ON CONFLICT (user_id, key) DO NOTHING;
