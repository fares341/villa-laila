-- Native volunteer application fields matching the Villa Layla Hostel Google Form.
ALTER TABLE job_applications
  ADD COLUMN IF NOT EXISTS origin_country text,
  ADD COLUMN IF NOT EXISTS vol_start_date text,
  ADD COLUMN IF NOT EXISTS vol_end_date text,
  ADD COLUMN IF NOT EXISTS superpowers text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS social_link text,
  ADD COLUMN IF NOT EXISTS activity_fit jsonb;
