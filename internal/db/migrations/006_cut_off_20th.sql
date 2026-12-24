-- Rent and water are now due by the 20th, not the 19th. Each new month keeps
-- the day of the one before, so moving the latest moves those that follow;
-- finished months keep theirs.
UPDATE billing_periods SET cut_off_date = SUBSTR(ends_on, 1, 8) || '20'
WHERE ends_on LIKE '____-__-__'
  AND cut_off_date = SUBSTR(ends_on, 1, 8) || '19'
  AND NOT EXISTS (
    SELECT 1 FROM billing_periods later
    WHERE later.user_id = billing_periods.user_id AND later.starts_on > billing_periods.starts_on
  );
