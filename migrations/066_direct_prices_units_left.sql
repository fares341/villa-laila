-- Exact bookable units/beds left on Little Hotelier (direct-book.com) for each night and room.
ALTER TABLE direct_prices ADD COLUMN IF NOT EXISTS units_left integer;
UPDATE direct_prices SET units_left = 0 WHERE available = false AND units_left IS NULL;
