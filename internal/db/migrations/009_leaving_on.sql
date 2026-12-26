-- The day a tenant has said they'll leave, while they are still in the unit:
-- moved_out is only set once they have.
ALTER TABLE tenancies ADD COLUMN leaving_on TEXT NOT NULL DEFAULT '';
