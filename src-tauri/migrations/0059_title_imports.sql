-- Movies & TV imports from other apps (Letterboxd, IMDb, Trakt, Simkl, MyAnimeList), each one
-- undoable: title_import_changes keeps what every write replaced, so Undo puts it back. Per
-- profile, never synced, and left out of backups (an undo after a restore would undo the wrong
-- rows).
CREATE TABLE IF NOT EXISTS title_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    file_name TEXT NOT NULL,
    titles INTEGER NOT NULL DEFAULT 0,
    episodes INTEGER NOT NULL DEFAULT 0,
    diary INTEGER NOT NULL DEFAULT 0,
    lists INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    undone_at INTEGER
);

CREATE TABLE IF NOT EXISTS title_import_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    import_id INTEGER NOT NULL,
    what TEXT NOT NULL CHECK (what IN ('library', 'progress', 'diary', 'list', 'list_item')),
    ref TEXT NOT NULL,                     -- the title id, media id, diary id, list id or "list\ttitle"
    before TEXT                            -- JSON of the row it replaced; NULL when it added one
);

CREATE INDEX IF NOT EXISTS idx_title_import_changes ON title_import_changes (import_id, id);
