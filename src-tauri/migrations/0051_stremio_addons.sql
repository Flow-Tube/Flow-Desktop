-- Stremio add-ons the user added as Movies & TV sources. The link often carries the user's own
-- configuration (debrid keys included), so it stays on this install: never synced or backed up.
-- Belongs to the install (db::device::pool).

CREATE TABLE IF NOT EXISTS stremio_addon (
    id TEXT PRIMARY KEY,
    manifest_url TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    logo TEXT,
    host TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL,
    added_at INTEGER NOT NULL
);
