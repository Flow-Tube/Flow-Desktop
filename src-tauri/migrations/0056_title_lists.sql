-- Movies & TV lists the viewer makes ("Weekend", "With family"). Each item keeps a copy of the
-- title, year and poster, like title_library, so a list shows without asking TMDB. Per profile
-- and in master backups, never synced.
CREATE TABLE IF NOT EXISTS title_lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    position INTEGER NOT NULL,             -- the lists' own order in Library
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS title_list_items (
    list_id INTEGER NOT NULL,
    title_id TEXT NOT NULL,                -- title:m<tmdb> (movie) or title:t<tmdb> (show)
    kind TEXT NOT NULL CHECK (kind IN ('movie', 'tv')),
    tmdb_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    year INTEGER,
    poster TEXT,
    position INTEGER NOT NULL,             -- the viewer's own order within the list
    added_at INTEGER NOT NULL,
    PRIMARY KEY (list_id, title_id)
);

CREATE INDEX IF NOT EXISTS idx_title_list_items_title ON title_list_items (title_id);
