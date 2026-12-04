-- DeArrow answers now keep the random time and length, and the frontend places the frame from them.
-- Rows cached before this hold a ready-made frame link instead, and an empty row for each failed request.
DELETE FROM dearrow_cache;
ALTER TABLE dearrow_cache DROP COLUMN random_frame_url;
ALTER TABLE dearrow_cache ADD COLUMN has_thumbnail_entry INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dearrow_cache ADD COLUMN random_time REAL;
ALTER TABLE dearrow_cache ADD COLUMN video_duration REAL;
