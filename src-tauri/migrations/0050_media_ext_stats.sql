-- How each Movies & TV extension has done when asked for a title: the ranker prefers ones that
-- find something. Belongs to the install (db::device::pool); never synced or backed up.

CREATE TABLE IF NOT EXISTS ext_stats (
    id TEXT PRIMARY KEY,
    successes INTEGER NOT NULL DEFAULT 0,
    failures INTEGER NOT NULL DEFAULT 0,
    avg_ms INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
);
