-- Community / Partner discounts for Events and Collabs
-- Allows admin to specify an external community/group name (e.g. "Solo Travels Community", "Casa Laila Hostel")
-- and define custom pricing for their members (none, fixed, percent, free, pwyw).

ALTER TABLE collabs ADD COLUMN IF NOT EXISTS community_name text;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS community_mode text NOT NULL DEFAULT 'none';
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS community_price_cents integer;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS community_discount_pct integer;

ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS is_community_guest boolean NOT NULL DEFAULT false;

ALTER TABLE events ADD COLUMN IF NOT EXISTS community_name text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS community_mode text NOT NULL DEFAULT 'none';
ALTER TABLE events ADD COLUMN IF NOT EXISTS community_price_cents bigint;
ALTER TABLE events ADD COLUMN IF NOT EXISTS community_discount_pct integer;

ALTER TABLE event_bookings ADD COLUMN IF NOT EXISTS is_community_guest boolean NOT NULL DEFAULT false;
