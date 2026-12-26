-- The video queue as the player last left it, so Continue watching brings back the playlist a video
-- was playing in. One row. state: JSON written and read by the player. Device-local, never synced.
CREATE TABLE IF NOT EXISTS video_queue_state (
    id       INTEGER PRIMARY KEY CHECK (id = 1),
    state    TEXT    NOT NULL,
    saved_at INTEGER NOT NULL
);
