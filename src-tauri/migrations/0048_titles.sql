-- Movies & TV: the watchlist and what has been watched, per profile. Never synced or backed up
-- (Flow for Android has no movies), and never mixed into watch_history.
CREATE TABLE IF NOT EXISTS title_library (
    id TEXT PRIMARY KEY NOT NULL,          -- title:m<tmdb> (movie) or title:t<tmdb> (show)
    kind TEXT NOT NULL CHECK (kind IN ('movie', 'tv')),
    tmdb_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    year INTEGER,
    poster TEXT,
    added_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS title_progress (
    media_id TEXT PRIMARY KEY NOT NULL,    -- title:m<tmdb> or title:e<show tmdb>:<season>:<episode>
    kind TEXT NOT NULL CHECK (kind IN ('movie', 'episode')),
    tmdb_id INTEGER NOT NULL,              -- the movie, or the episode's show
    season INTEGER,
    episode INTEGER,
    position_ms INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    watched INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_title_progress_tmdb ON title_progress (tmdb_id, season, episode);

-- TMDB responses by request (language included), revalidated with their ETag.
CREATE TABLE IF NOT EXISTS titles_cache (
    url TEXT PRIMARY KEY NOT NULL,
    body TEXT NOT NULL,
    etag TEXT,
    fetched_at INTEGER NOT NULL
);
