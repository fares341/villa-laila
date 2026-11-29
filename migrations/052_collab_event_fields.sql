-- Collab events get every option of a normal event, on top of their own fields:
-- cost, villa-guest price, dinner add-on, another event the same day, booking choices (meals / ticket types),
-- the weekly menu shown on the page, and «what's included».
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS cost_cents integer;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS guest_mode text NOT NULL DEFAULT 'none';
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS guest_price_cents integer;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS guest_discount_pct integer;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS dinner_cents integer;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS addon_event_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS options jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS menu_kind text;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS includes jsonb NOT NULL DEFAULT '{}'::jsonb;   -- {ar: [...], en: [...]}

-- What each ticket booked: the choice, villa guest, dinner, the same-day event (its own event booking) and the total.
ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS option_key text;
ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS is_hotel_guest boolean NOT NULL DEFAULT false;
ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS dinner boolean NOT NULL DEFAULT false;
ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS dinner_cents integer;
ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS addon_event_id uuid;
ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS addon_booking_id uuid;
ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS total_cents integer;
