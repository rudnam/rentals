-- What was received together, such as a month's rent and water, is a row for
-- each part. The parts after the first have the first one's id here, so they
-- are listed, corrected and deleted as one payment. The first's is empty.
ALTER TABLE payments ADD COLUMN paid_with INTEGER;
