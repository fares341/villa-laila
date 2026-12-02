-- Which choice of the same-day event was booked with a ticket (e.g. Pool Day + «Egyptian breakfast»), for the kitchen.
ALTER TABLE event_bookings ADD COLUMN IF NOT EXISTS addon_option text;
