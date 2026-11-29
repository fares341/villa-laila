-- Meals library: A catalog of all recipes/meals (title, dishes, description, photo).
-- The owner can save unlimited meals (20, 50, etc.), and assign which meal is served on which day
-- without having to re-type or delete anything every week.
CREATE TABLE IF NOT EXISTS meals_library (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meal        text NOT NULL DEFAULT 'dinner',
  title       jsonb NOT NULL DEFAULT '{}'::jsonb,
  dishes      jsonb NOT NULL DEFAULT '[]'::jsonb,
  description jsonb NOT NULL DEFAULT '{}'::jsonb,
  photo       bytea,
  photo_mime  text,
  image_url   text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS meals_library_meal_idx ON meals_library(meal, updated_at DESC);

ALTER TABLE weekly_menu ADD COLUMN IF NOT EXISTS meal_id uuid REFERENCES meals_library(id) ON DELETE SET NULL;

INSERT INTO meals_library (meal, title, dishes, description, photo, photo_mime, image_url, created_at, updated_at)
SELECT w.meal, w.title, w.dishes, w.description, w.photo, w.photo_mime, w.image_url, w.updated_at, w.updated_at
FROM weekly_menu w
WHERE NOT EXISTS (
  SELECT 1 FROM meals_library l 
  WHERE l.meal = w.meal 
    AND lower(coalesce(l.title->>'ar', '')) = lower(coalesce(w.title->>'ar', ''))
    AND lower(coalesce(l.title->>'en', '')) = lower(coalesce(w.title->>'en', ''))
);

UPDATE weekly_menu w
SET meal_id = l.id
FROM meals_library l
WHERE w.meal = l.meal
  AND lower(coalesce(w.title->>'ar', '')) = lower(coalesce(l.title->>'ar', ''))
  AND lower(coalesce(w.title->>'en', '')) = lower(coalesce(l.title->>'en', ''))
  AND w.meal_id IS NULL;
