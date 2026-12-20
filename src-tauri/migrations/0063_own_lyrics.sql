-- Lyrics the user wrote, edited or synced for a song, as LRC text. Kept apart from the lyrics
-- cache, which Clear lyrics cache and Refresh delete, and per profile, unlike that cache.
CREATE TABLE IF NOT EXISTS own_lyrics (
    video_id TEXT PRIMARY KEY NOT NULL,
    lrc TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
