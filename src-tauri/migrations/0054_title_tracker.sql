-- Movies & TV tracker: every title in title_library gets a status, a rating, notes and a rewatch
-- count; episodes get their own rating; title_diary keeps each watch, with its note. Per
-- profile and in master backups, never synced (Flow for Android has no movies).
ALTER TABLE title_library ADD COLUMN status TEXT NOT NULL DEFAULT 'plan'
    CHECK (status IN ('watching', 'plan', 'paused', 'dropped', 'completed'));
-- 1 to 10: half stars on a five star scale.
ALTER TABLE title_library ADD COLUMN rating INTEGER CHECK (rating BETWEEN 1 AND 10);
ALTER TABLE title_library ADD COLUMN notes TEXT;
ALTER TABLE title_library ADD COLUMN rewatches INTEGER NOT NULL DEFAULT 0;
ALTER TABLE title_library ADD COLUMN started_at INTEGER;
ALTER TABLE title_library ADD COLUMN finished_at INTEGER;
-- New episode or release reminders: NULL follows the status (on while Watching), 1 on, 0 off.
ALTER TABLE title_library ADD COLUMN remind INTEGER;

ALTER TABLE title_progress ADD COLUMN rating INTEGER CHECK (rating BETWEEN 1 AND 10);

-- The watchlist becomes Plan to watch. A saved movie already watched is Completed, and a saved
-- title with anything played is Watching.
UPDATE title_library
SET status = 'completed',
    finished_at = (SELECT MAX(p.updated_at) FROM title_progress p
                   WHERE p.kind = 'movie' AND p.tmdb_id = title_library.tmdb_id)
WHERE kind = 'movie'
  AND EXISTS (SELECT 1 FROM title_progress p
              WHERE p.kind = 'movie' AND p.tmdb_id = title_library.tmdb_id AND p.watched = 1);

UPDATE title_library
SET status = 'watching',
    started_at = (SELECT MIN(p.updated_at) FROM title_progress p
                  WHERE p.tmdb_id = title_library.tmdb_id
                    AND p.kind = CASE title_library.kind WHEN 'movie' THEN 'movie' ELSE 'episode' END)
WHERE status = 'plan'
  AND EXISTS (SELECT 1 FROM title_progress p
              WHERE p.tmdb_id = title_library.tmdb_id
                AND p.kind = CASE title_library.kind WHEN 'movie' THEN 'movie' ELSE 'episode' END);

CREATE INDEX IF NOT EXISTS idx_title_library_status ON title_library (status, updated_at);

-- One line per watch. The title, poster and episode numbers are copied, so a line outlives the
-- title leaving the library.
CREATE TABLE IF NOT EXISTS title_diary (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    media_id TEXT NOT NULL,                -- the movie or episode; the show for a bulk mark
    title_id TEXT NOT NULL,                -- the movie, or the episode's show
    title TEXT NOT NULL,
    poster TEXT,
    season INTEGER,
    episode INTEGER,
    -- Episodes one bulk mark covered ("I've seen this show"); NULL for a single watch.
    episodes INTEGER,
    watched_at INTEGER,                    -- NULL: watched before, date unknown
    rewatch INTEGER NOT NULL DEFAULT 0,
    rating INTEGER CHECK (rating BETWEEN 1 AND 10),
    note TEXT,
    source TEXT NOT NULL CHECK (source IN ('play', 'manual', 'bulk', 'file')),
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_title_diary_when ON title_diary (watched_at, created_at);
CREATE INDEX IF NOT EXISTS idx_title_diary_media ON title_diary (media_id, created_at);
CREATE INDEX IF NOT EXISTS idx_title_diary_title ON title_diary (title_id);
