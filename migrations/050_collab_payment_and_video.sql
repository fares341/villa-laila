-- Add payment methods, partner instapay, and regular video to collabs and collab_rsvps
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS pay_methods text[] NOT NULL DEFAULT '{cash}';
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS partner_instapay jsonb DEFAULT '{}'::jsonb;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS regular_video text;

ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS pay_method text DEFAULT 'cash';
ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS pay_status text DEFAULT 'pending';
ALTER TABLE collab_rsvps ADD COLUMN IF NOT EXISTS proof_url text;