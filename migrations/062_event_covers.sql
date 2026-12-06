-- Covers and videos of collab pages on every event: inside cover, video cover, a video under the description, photos.
ALTER TABLE events ADD COLUMN IF NOT EXISTS inner_cover text;    -- big photo at the top of the event page (image = outside cover)
ALTER TABLE events ADD COLUMN IF NOT EXISTS cover_video text;    -- silent looping video at the top of the page
ALTER TABLE events ADD COLUMN IF NOT EXISTS regular_video text;  -- a video under the description (upload or YouTube / Instagram link)
ALTER TABLE events ADD COLUMN IF NOT EXISTS photos jsonb NOT NULL DEFAULT '[]'::jsonb;  -- photo strip on the page
