-- The owner's set-up (properties, water meters, tenants) and one row per unit
-- per month, in place of what was fixed in code. The columns this replaces
-- (units.property_group, billing_periods.mw_*, water_readings, rent_payments)
-- stay for the previous release; a later migration drops them.

CREATE TABLE rental_settings (
    user_id        INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    water_provider TEXT NOT NULL
);

CREATE TABLE properties (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    created_at DATETIME NOT NULL
);
CREATE INDEX properties_user_id_idx ON properties (user_id, id);

-- Dates picked by the owner are text: YYYY-MM-DD, or free text ("Nov 27")
-- in rows from before this migration.
ALTER TABLE billing_periods ADD COLUMN starts_on TEXT NOT NULL DEFAULT '';
ALTER TABLE billing_periods ADD COLUMN ends_on TEXT NOT NULL DEFAULT '';
ALTER TABLE billing_periods ADD COLUMN slips_printed INTEGER NOT NULL DEFAULT 0;

ALTER TABLE units ADD COLUMN property_id INTEGER REFERENCES properties (id) ON DELETE SET NULL;
ALTER TABLE units ADD COLUMN section TEXT NOT NULL DEFAULT '';
ALTER TABLE units ADD COLUMN extra_label TEXT NOT NULL DEFAULT '';
-- 'own' (the tenant pays the provider), 'billed' (in-house meter) or
-- 'common' (in-house meter nobody is billed for).
ALTER TABLE units ADD COLUMN water TEXT NOT NULL DEFAULT 'own';
-- The month the unit was removed: earlier months still show it.
ALTER TABLE units ADD COLUMN removed_period_id INTEGER REFERENCES billing_periods (id) ON DELETE SET NULL;

-- The provider's bills for a month, one per main meter.
CREATE TABLE water_bills (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    period_id  INTEGER NOT NULL REFERENCES billing_periods (id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    usage      REAL NOT NULL DEFAULT 0,
    amount     REAL NOT NULL DEFAULT 0
);
CREATE INDEX water_bills_user_id_idx ON water_bills (user_id, period_id, id);

-- One stay in a unit. No open tenancy (moved_out = '') means it's vacant.
CREATE TABLE tenancies (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    unit_id         INTEGER NOT NULL REFERENCES units (id) ON DELETE CASCADE,
    moved_in        TEXT NOT NULL DEFAULT '',
    moved_out       TEXT NOT NULL DEFAULT '',
    deposit         TEXT NOT NULL DEFAULT '',
    -- Set when they moved in during a month the app has: that month's water
    -- used before them, and its rent when it isn't a full month's.
    start_period_id INTEGER REFERENCES billing_periods (id) ON DELETE SET NULL,
    start_usage     REAL NOT NULL DEFAULT 0,
    first_rent      REAL,
    end_period_id   INTEGER REFERENCES billing_periods (id) ON DELETE SET NULL,
    end_reading     REAL -- the in-house meter's when they left
);
CREATE INDEX tenancies_user_id_idx ON tenancies (user_id, unit_id, id);

-- A unit in a month: its reading and terms then, so changing the rent or the
-- tenant later leaves past months alone.
CREATE TABLE unit_months (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    period_id        INTEGER NOT NULL REFERENCES billing_periods (id) ON DELETE CASCADE,
    unit_id          INTEGER NOT NULL REFERENCES units (id) ON DELETE CASCADE,
    tenancy_id       INTEGER REFERENCES tenancies (id) ON DELETE SET NULL,
    previous_reading REAL NOT NULL DEFAULT 0,
    present_reading  REAL, -- NULL until it is read
    replaced_usage   REAL NOT NULL DEFAULT 0, -- counted by a meter replaced this month
    water            TEXT NOT NULL,
    rent             REAL NOT NULL DEFAULT 0,
    extra            REAL NOT NULL DEFAULT 0,
    UNIQUE (period_id, unit_id)
);
CREATE INDEX unit_months_user_id_idx ON unit_months (user_id, period_id);

ALTER TABLE overdue_items ADD COLUMN tenancy_id INTEGER REFERENCES tenancies (id) ON DELETE SET NULL;
-- The month whose bill this is, when the app carried it over: from starting
-- the next month (origin 'month') or from moving out ('move-out').
ALTER TABLE overdue_items ADD COLUMN charge_period_id INTEGER REFERENCES billing_periods (id) ON DELETE SET NULL;
ALTER TABLE overdue_items ADD COLUMN origin TEXT NOT NULL DEFAULT '';

-- Money received: for a month's rent or water, or for an overdue item.
CREATE TABLE payments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    unit_id    INTEGER NOT NULL REFERENCES units (id) ON DELETE CASCADE,
    period_id  INTEGER NOT NULL REFERENCES billing_periods (id) ON DELETE CASCADE,
    tenancy_id INTEGER REFERENCES tenancies (id) ON DELETE SET NULL,
    overdue_id INTEGER REFERENCES overdue_items (id) ON DELETE CASCADE,
    kind       TEXT NOT NULL, -- 'water' | 'rent'
    amount     REAL NOT NULL,
    paid_on    TEXT NOT NULL,
    created_at DATETIME NOT NULL
);
CREATE INDEX payments_user_id_idx ON payments (user_id, period_id);
CREATE INDEX payments_overdue_id_idx ON payments (overdue_id);

-- Existing accounts.
INSERT INTO properties (user_id, name, created_at)
SELECT user_id,
       CASE property_group
           WHEN 'ba-water' THEN 'Bagong Anyo 1A–4F'
           WHEN 'ba-rent' THEN 'Bagong Anyo Ba-A–F'
           WHEN 'lh' THEN 'Lifehomes'
           WHEN 'dma' THEN 'DMA'
           WHEN 'gp-eton' THEN 'Govs Place & Eton'
           ELSE property_group END AS name,
       MIN(created_at)
FROM units
GROUP BY user_id, property_group
ORDER BY user_id, MIN(sort_order), MIN(id);

UPDATE units SET
    property_id = (SELECT p.id FROM properties p
                   WHERE p.user_id = units.user_id AND p.name = CASE units.property_group
                       WHEN 'ba-water' THEN 'Bagong Anyo 1A–4F'
                       WHEN 'ba-rent' THEN 'Bagong Anyo Ba-A–F'
                       WHEN 'lh' THEN 'Lifehomes'
                       WHEN 'dma' THEN 'DMA'
                       WHEN 'gp-eton' THEN 'Govs Place & Eton'
                       ELSE units.property_group END),
    extra_label = CASE WHEN parking_fee > 0 THEN 'Motor' ELSE '' END,
    water = CASE WHEN has_water_meter = 0 THEN 'own' WHEN LOWER(code) = 'service' THEN 'common' ELSE 'billed' END,
    section = CASE
        WHEN has_water_meter = 0 THEN ''
        WHEN code LIKE 'BA-1_' THEN '1st floor'
        WHEN code LIKE 'BA-2_' THEN '2nd floor'
        WHEN code LIKE 'BA-3_' THEN '3rd floor'
        WHEN code LIKE 'BA-4_' THEN '4th floor'
        ELSE '' END;

INSERT INTO water_bills (user_id, period_id, name, usage, amount)
SELECT user_id, id, '1A', mw_1a_cum, mw_1a_amount FROM billing_periods
UNION ALL SELECT user_id, id, '2A', mw_2a_cum, mw_2a_amount FROM billing_periods
UNION ALL SELECT user_id, id, '3A', mw_3a_cum, mw_3a_amount FROM billing_periods
UNION ALL SELECT user_id, id, '4A', mw_4a_cum, mw_4a_amount FROM billing_periods
ORDER BY 2, 3;

INSERT INTO tenancies (user_id, unit_id, moved_in, deposit)
SELECT user_id, id, move_in_date, deposit_note FROM units ORDER BY id;

INSERT INTO unit_months (user_id, period_id, unit_id, tenancy_id, previous_reading, present_reading, water, rent, extra)
SELECT u.user_id, p.id, u.id, t.id, COALESCE(r.prev_reading, 0), r.present_reading, u.water, u.base_rent, u.parking_fee
FROM units u
JOIN billing_periods p ON p.user_id = u.user_id
JOIN tenancies t ON t.unit_id = u.id
LEFT JOIN water_readings r ON r.unit_id = u.id AND r.period_id = p.id
ORDER BY p.id, u.id;

UPDATE overdue_items SET tenancy_id = (SELECT t.id FROM tenancies t WHERE t.unit_id = overdue_items.unit_id);

INSERT INTO payments (user_id, unit_id, period_id, tenancy_id, kind, amount, paid_on, created_at)
SELECT r.user_id, r.unit_id, r.period_id, t.id, 'water', r.paid_amount, r.paid_date, p.created_at
FROM water_readings r
JOIN billing_periods p ON p.id = r.period_id
JOIN tenancies t ON t.unit_id = r.unit_id
WHERE r.paid_amount > 0
ORDER BY r.id;

-- Rent payments weren't tied to a month: use the one open when it was recorded.
INSERT INTO payments (user_id, unit_id, period_id, tenancy_id, kind, amount, paid_on, created_at)
SELECT r.user_id, r.unit_id, m.period_id, t.id, 'rent', r.paid_amount, r.paid_date, r.updated_at
FROM rent_payments r
JOIN (
    SELECT rp.id,
           COALESCE(
               (SELECT MAX(p.id) FROM billing_periods p WHERE p.user_id = rp.user_id AND p.created_at <= rp.updated_at),
               (SELECT MIN(p.id) FROM billing_periods p WHERE p.user_id = rp.user_id)) AS period_id
    FROM rent_payments rp
) m ON m.id = r.id
JOIN tenancies t ON t.unit_id = r.unit_id
WHERE r.paid_amount > 0 AND m.period_id IS NOT NULL
ORDER BY r.id;
