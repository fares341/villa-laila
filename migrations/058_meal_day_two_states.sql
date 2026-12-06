-- Day-by-day menu: only «available» or «not available» now. Meals that were «hidden» become «not available»
-- (shown with an empty plate and not selectable).
UPDATE meal_day_status SET status = 'unavailable' WHERE status = 'hidden';
