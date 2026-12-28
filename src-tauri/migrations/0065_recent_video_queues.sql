-- The queues videos were last played in, so Continue watching brings each one's playlist back.
-- state: JSON written and read by the player. Device-local, never synced. Replaces 0064's single queue.
CREATE TABLE IF NOT EXISTS video_queues (
    key      TEXT    PRIMARY KEY NOT NULL,
    state    TEXT    NOT NULL,
    saved_at INTEGER NOT NULL
);

-- Which queue each video was last played from.
CREATE TABLE IF NOT EXISTS video_queue_videos (
    video_id  TEXT PRIMARY KEY NOT NULL,
    queue_key TEXT NOT NULL REFERENCES video_queues(key) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_video_queue_videos_queue ON video_queue_videos(queue_key);

INSERT INTO video_queues (key, state, saved_at)
SELECT 'last', state, saved_at FROM video_queue_state
WHERE json_valid(state) AND json_extract(state, '$.currentVideoId') IS NOT NULL;

INSERT INTO video_queue_videos (video_id, queue_key)
SELECT json_extract(state, '$.currentVideoId'), key FROM video_queues;

DROP TABLE video_queue_state;
