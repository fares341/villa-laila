-- An event made with partners is a collab event: same event, same options, plus its partners
-- (name, logo, Instagram) shown next to Villa Layla on the page, cards and calendar.
ALTER TABLE events ADD COLUMN IF NOT EXISTS partners jsonb NOT NULL DEFAULT '[]'::jsonb;   -- [{name, logo, link}]
