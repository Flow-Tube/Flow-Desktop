-- Movies and episodes saved for offline watching. The files are on this computer, so the rows
-- belong to the install (db::device::pool): never synced, never backed up. One download per
-- movie or episode; downloading it again replaces it.
CREATE TABLE IF NOT EXISTS title_downloads (
    media_id TEXT PRIMARY KEY NOT NULL,     -- title:m<tmdb> or title:e<show tmdb>:<season>:<episode>
    kind TEXT NOT NULL CHECK (kind IN ('movie', 'episode')),
    tmdb_id INTEGER NOT NULL,               -- the movie, or the episode's show
    season INTEGER,
    episode INTEGER,
    title TEXT NOT NULL,                    -- the movie or the show
    episode_name TEXT,
    year INTEGER,
    file_path TEXT NOT NULL,
    -- 'fragmented': Flow's own MP4 made from a stream; 'file': a file saved as it came.
    layout TEXT NOT NULL CHECK (layout IN ('fragmented', 'file')),
    container TEXT NOT NULL,                -- mp4, mkv, webm…
    size_bytes INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    height INTEGER,
    video_codec TEXT,
    audio_codec TEXT,
    audio_lang TEXT,
    -- [{ lang, label, forced, path }]: subtitle files saved next to the media.
    subtitles_json TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT '',        -- the provider's name, for the source pane
    poster_path TEXT,                       -- Flow's copies of the artwork, in app data
    still_path TEXT,
    -- What cards, the player and an offline title page show: overview, runtime, genres…
    details_json TEXT NOT NULL DEFAULT '{}',
    skips_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_title_downloads_tmdb ON title_downloads (tmdb_id, season, episode);

-- Downloads that haven't finished, so they survive a restart. `request_json` is what was asked
-- for, never a stream link (links expire); `state_json` is how far the file got.
CREATE TABLE IF NOT EXISTS title_download_jobs (
    id TEXT PRIMARY KEY NOT NULL,
    media_id TEXT NOT NULL UNIQUE,
    request_json TEXT NOT NULL,
    file_path TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued', 'paused', 'failed')),
    error TEXT,
    state_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
