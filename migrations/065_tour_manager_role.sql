-- Tour managers: dashboard logins that work on website tours only (/dashboard/site-tours and tour bookings).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('owner','manager','receptionist','event_manager','tour_manager'));
