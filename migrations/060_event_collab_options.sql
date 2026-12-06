-- Every option a collab event had, now on any event (a collab event = an event with partners).
ALTER TABLE events ADD COLUMN IF NOT EXISTS price_mode text NOT NULL DEFAULT 'fixed';      -- fixed | free | pwyw (visitors)
ALTER TABLE events ADD COLUMN IF NOT EXISTS price_note jsonb NOT NULL DEFAULT '{}'::jsonb;  -- {ar,en} short note under the price
ALTER TABLE events ADD COLUMN IF NOT EXISTS partner_instapay jsonb NOT NULL DEFAULT '{}'::jsonb; -- {address,name,phone,link}: InstaPay goes to the partner
ALTER TABLE events ADD COLUMN IF NOT EXISTS questions jsonb NOT NULL DEFAULT '[]'::jsonb;  -- extra questions on the booking form
ALTER TABLE events ADD COLUMN IF NOT EXISTS notify_emails text[] NOT NULL DEFAULT '{}';    -- every booking e-mailed to these
ALTER TABLE events ADD COLUMN IF NOT EXISTS signup_mode text NOT NULL DEFAULT 'here';      -- here | link
ALTER TABLE events ADD COLUMN IF NOT EXISTS signup_url text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS accent text;
ALTER TABLE event_bookings ADD COLUMN IF NOT EXISTS answers jsonb;
