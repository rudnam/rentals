-- What the owner jots beside a payment, and a new tenant's security deposit
-- while it's still to be paid (payments of kind 'deposit'). Deposits recorded
-- before this count as received.
ALTER TABLE payments ADD COLUMN note TEXT NOT NULL DEFAULT '';
ALTER TABLE tenancies ADD COLUMN deposit_due REAL NOT NULL DEFAULT 0;
