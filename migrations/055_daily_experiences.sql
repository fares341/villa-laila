-- «Daily Experiences»: the events that run (almost) every day (Pool Day, Breakfast, Dinner) sit in a fixed row at the
-- top of the events section; everything else is on the Events Calendar. Switched on for events that run 5+ days a week.
ALTER TABLE events ADD COLUMN IF NOT EXISTS daily boolean;
UPDATE events SET daily = (recurrence = 'daily' OR (recurrence = 'weekly' AND COALESCE(array_length(weekdays, 1), 0) >= 5)) WHERE daily IS NULL;
ALTER TABLE events ALTER COLUMN daily SET DEFAULT false;
UPDATE events SET daily = false WHERE daily IS NULL;
ALTER TABLE events ALTER COLUMN daily SET NOT NULL;
