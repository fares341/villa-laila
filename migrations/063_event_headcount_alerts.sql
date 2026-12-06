-- Tracks 2-hour pre-event headcount summaries sent to event admins on Telegram so each occurrence alerts once.
CREATE TABLE IF NOT EXISTS event_headcount_alerts (
  kind text NOT NULL,
  ref_id uuid NOT NULL,
  event_date date NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref_id, event_date)
);
