-- The last collab options on every event: meals of the night, and e-mail invitations.
ALTER TABLE events ADD COLUMN IF NOT EXISTS meals jsonb NOT NULL DEFAULT '[]'::jsonb;  -- [{title, points, img, from?, price_cents?}]
CREATE TABLE IF NOT EXISTS event_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text,
  status text NOT NULL DEFAULT 'sent',   -- sent | failed
  error text,
  sent_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, email)
);
