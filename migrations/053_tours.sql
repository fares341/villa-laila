-- Tours: a full activity page in the order GetYourGuide uses (gallery, badges, «About this activity», highlights,
-- description, itinerary, includes / excludes, meeting point, important info, FAQ, reviews), a booking widget with
-- age categories, options and time slots, and real bookings paid like events (InstaPay / at the villa / Paymob).
CREATE TABLE IF NOT EXISTS tours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  -- Header
  category jsonb NOT NULL DEFAULT '{}',          -- {ar, en} e.g. Day trip · Desert safari
  provider text,                                 -- who runs it (shown as «Activity provider»)
  title jsonb NOT NULL DEFAULT '{}',
  summary jsonb NOT NULL DEFAULT '{}',
  badges text[] NOT NULL DEFAULT '{}',           -- bestseller | likely_to_sell_out | new | top_rated | skip_line | villa_pick
  cover text,
  gallery jsonb NOT NULL DEFAULT '[]',           -- ["/api/media/site/…", …]
  -- About this activity
  free_cancel boolean NOT NULL DEFAULT false,
  free_cancel_hours integer NOT NULL DEFAULT 24,
  free_cancel_text jsonb NOT NULL DEFAULT '{}',
  reserve_later boolean NOT NULL DEFAULT false,  -- reserve now, pay at the villa
  duration_value numeric(6,1),
  duration_unit text NOT NULL DEFAULT 'hours' CHECK (duration_unit IN ('minutes','hours','days')),
  duration_text jsonb NOT NULL DEFAULT '{}',     -- free text shown when there is no number («2 days / 1 night»)
  guide_langs text[] NOT NULL DEFAULT '{}',      -- live tour guide: en, ar, fr, de, es, it, ru, zh …
  audio_langs text[] NOT NULL DEFAULT '{}',      -- audio guide
  wheelchair boolean NOT NULL DEFAULT false,
  group_type text NOT NULL DEFAULT 'public' CHECK (group_type IN ('public','small','private')),
  group_max integer,
  pickup boolean NOT NULL DEFAULT false,
  pickup_text jsonb NOT NULL DEFAULT '{}',
  -- Experience
  highlights jsonb NOT NULL DEFAULT '{}',        -- {ar: [...], en: [...]}
  description jsonb NOT NULL DEFAULT '{}',       -- {ar, en} rich text (html)
  itinerary jsonb NOT NULL DEFAULT '[]',         -- [{kind: start|stop|end, name{ar,en}, minutes, text{ar,en}, admission: included|free|extra|null}]
  includes jsonb NOT NULL DEFAULT '{}',
  excludes jsonb NOT NULL DEFAULT '{}',
  meeting_text jsonb NOT NULL DEFAULT '{}',
  meeting_lat numeric(9,6),
  meeting_lng numeric(9,6),
  meeting_map_url text,
  not_suitable jsonb NOT NULL DEFAULT '{}',
  bring jsonb NOT NULL DEFAULT '{}',
  not_allowed jsonb NOT NULL DEFAULT '{}',
  know_before jsonb NOT NULL DEFAULT '{}',
  faqs jsonb NOT NULL DEFAULT '[]',              -- [{q{ar,en}, a{ar,en}}]
  -- Booking
  age_categories jsonb NOT NULL DEFAULT '[]',    -- [{key: adult|child|infant|senior|youth, label{ar,en}, min, max}]
  options jsonb NOT NULL DEFAULT '[]',           -- [{key, name{ar,en}, text{ar,en}, duration{ar,en}, times: ['09:00'], weekdays: [0..6], prices: {adult: cents, …}, capacity}]
  min_people integer NOT NULL DEFAULT 1,
  max_people integer NOT NULL DEFAULT 15,
  book_ahead_hours integer NOT NULL DEFAULT 12,
  pay_methods text[] NOT NULL DEFAULT '{instapay,cash}',
  currency text NOT NULL DEFAULT 'EGP',
  site_tour_id uuid,                             -- the old home-page card it came from
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tour_web_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  tour_id uuid NOT NULL REFERENCES tours(id),
  option_key text NOT NULL,
  tour_date date NOT NULL,
  start_time text,
  counts jsonb NOT NULL DEFAULT '{}',            -- {adult: 2, child: 1}
  people integer NOT NULL,
  total_cents integer NOT NULL,
  currency text NOT NULL DEFAULT 'EGP',
  full_name text NOT NULL,
  phone text NOT NULL,
  email text,
  language text NOT NULL DEFAULT 'en',
  note text,
  pay_method text NOT NULL CHECK (pay_method IN ('instapay','cash','paymob')),
  status text NOT NULL CHECK (status IN ('awaiting_payment','pending_verification','pay_on_site','paid','cancelled','expired')),
  hold_expires_at timestamptz,
  proof bytea,
  proof_mime text,
  paid_at timestamptz,
  review_token text NOT NULL DEFAULT substr(md5(random()::text || clock_timestamp()::text), 1, 24),
  admin_notified_at timestamptz,
  staff_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tour_web_bookings_day_idx ON tour_web_bookings(tour_id, tour_date);

-- Only real reviews: written by a guest from their booking (after the tour), or copied from a real public review with
-- its source and link. Staff can hide a review, not write one.
CREATE TABLE IF NOT EXISTS tour_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tour_id uuid NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
  booking_id uuid UNIQUE REFERENCES tour_web_bookings(id),
  source text NOT NULL CHECK (source IN ('guest','imported')),
  source_name text,
  source_url text,
  author text NOT NULL,
  country text,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  r_guide integer CHECK (r_guide BETWEEN 1 AND 5),
  r_organization integer CHECK (r_organization BETWEEN 1 AND 5),
  r_value integer CHECK (r_value BETWEEN 1 AND 5),
  r_service integer CHECK (r_service BETWEEN 1 AND 5),
  body text,
  lang text,
  visited_on date,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source = 'guest' AND booking_id IS NOT NULL OR source = 'imported' AND source_name IS NOT NULL AND source_url ~ '^https?://')
);

-- Paymob can pay a tour booking too.
ALTER TABLE online_payments ADD COLUMN IF NOT EXISTS tour_booking_id uuid REFERENCES tour_web_bookings(id);
ALTER TABLE online_payments DROP CONSTRAINT IF EXISTS online_payments_kind_check;
ALTER TABLE online_payments ADD CONSTRAINT online_payments_kind_check CHECK (kind IN ('room','event','tour'));
ALTER TABLE online_payments DROP CONSTRAINT IF EXISTS online_payments_check;
ALTER TABLE online_payments ADD CONSTRAINT online_payments_check CHECK (kind = 'room' AND reservation_id IS NOT NULL OR kind = 'event' AND event_booking_id IS NOT NULL OR kind = 'tour' AND tour_booking_id IS NOT NULL);

-- The day trips already on the home page become tours (once). Prices are left empty: set them in the dashboard.
INSERT INTO tours(slug, active, sort_order, title, duration_text, category, cover, gallery, highlights, includes, excludes, age_categories, options, site_tour_id)
SELECT
  COALESCE(NULLIF(trim(both '-' from regexp_replace(lower(st.name->>'en'), '[^a-z0-9]+', '-', 'g')), ''), 'tour') || CASE WHEN count(*) OVER (PARTITION BY lower(st.name->>'en')) > 1 THEN '-' || left(st.id::text, 4) ELSE '' END,
  st.active, st.sort_order, st.name, st.duration, st.tag,
  st.image, CASE WHEN st.image IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(st.image) END,
  st.included, st.included,
  CASE WHEN jsonb_typeof(st.excluded->'en') = 'array' THEN st.excluded
       ELSE jsonb_build_object('ar', jsonb_build_array(regexp_replace(COALESCE(st.excluded->>'ar', ''), '^لا يشمل:\s*', '')), 'en', jsonb_build_array(regexp_replace(COALESCE(st.excluded->>'en', ''), '^Exclude[s]?:\s*', '', 'i'))) END,
  '[{"key":"adult","label":{"ar":"بالغ","en":"Adult"},"min":12,"max":99},{"key":"child","label":{"ar":"طفل","en":"Child"},"min":4,"max":11}]'::jsonb,
  '[{"key":"standard","name":{"ar":"الرحلة","en":"The tour"},"text":{},"duration":{},"times":["08:30"],"weekdays":[0,1,2,3,4,5,6],"prices":{}}]'::jsonb,
  st.id
FROM site_tours st
WHERE NOT EXISTS (SELECT 1 FROM tours t WHERE t.site_tour_id = st.id);
