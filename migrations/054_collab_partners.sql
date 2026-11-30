-- A collab event can have more than one partner: the first stays in partner_name / partner_logo / partner_link
-- (and gets the InstaPay money when tickets are paid to the partner), the others are listed here.
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS partners jsonb NOT NULL DEFAULT '[]'::jsonb;   -- [{name, logo, link}]
