-- The demo is gone: delete the demo accounts still here, with everything in
-- them. users.demo_expires_at stays, always NULL, because the previous
-- release reads it.
DELETE FROM users WHERE demo_expires_at IS NOT NULL;
