-- A unit rented for short stays: no tenant and no set rent, only payments as
-- they come in. Each month keeps what the unit was then, as with its rent.
ALTER TABLE units ADD COLUMN short_stays INTEGER NOT NULL DEFAULT 0;
ALTER TABLE unit_months ADD COLUMN short_stays INTEGER NOT NULL DEFAULT 0;
