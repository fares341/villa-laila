-- A meal on one specific date can be hidden (not shown that day) or shown as «not available» (can't be chosen).
-- No row = available as usual. meal = dinner | breakfast; slot = 0 for dinner, 0/1 for «Breakfast 1 / 2».
CREATE TABLE IF NOT EXISTS meal_day_status (
  day        date NOT NULL,
  meal       text NOT NULL CHECK (meal IN ('dinner', 'breakfast')),
  slot       int  NOT NULL DEFAULT 0,
  status     text NOT NULL CHECK (status IN ('hidden', 'unavailable')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text,
  PRIMARY KEY (day, meal, slot)
);
