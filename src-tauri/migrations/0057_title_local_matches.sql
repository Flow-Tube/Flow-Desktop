-- Which movie or episode each local video file is (Phase 5). A file id is the hash of its path,
-- so a match survives a rescan; modified_ms says when the file last changed, so a replaced file
-- is matched again. Each row keeps a copy of the title, year and poster so the review list shows
-- without TMDB. Per profile and in master backups, never synced.
CREATE TABLE IF NOT EXISTS title_local_matches (
    file_id TEXT PRIMARY KEY NOT NULL,
    media_id TEXT,                         -- title:m<tmdb> or title:e<show>:<season>:<episode>; NULL = no match
    title TEXT NOT NULL DEFAULT '',
    year INTEGER,
    poster TEXT,
    confidence TEXT NOT NULL CHECK (confidence IN ('sure', 'likely', 'none')),
    confirmed INTEGER NOT NULL DEFAULT 0,  -- set by the viewer: never matched again
    modified_ms INTEGER NOT NULL,
    matched_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_title_local_matches_media ON title_local_matches (media_id);
