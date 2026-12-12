-- «Coming Soon»: an event announced on the website (its outside cover and date, with a Coming Soon badge) while it is
-- still being planned. No price, description or details are shown, its page can't be opened and it can't be booked.
-- Status in the dashboard: Hidden (active=false) · Coming Soon (active=true, coming_soon=true) · Published (active=true).
ALTER TABLE events ADD COLUMN IF NOT EXISTS coming_soon boolean NOT NULL DEFAULT false;
