-- New episode and release notifications already sent, one row per movie or episode id, so each
-- goes out once. Per profile, never synced; old rows are dropped as new ones come in.
CREATE TABLE IF NOT EXISTS title_air_notified (
    id TEXT PRIMARY KEY NOT NULL,
    notified_at INTEGER NOT NULL
);
