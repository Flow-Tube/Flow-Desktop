-- The poster the viewer picked for a movie or show, shown in place of TMDB's own everywhere in
-- the profile. `file_path` is TMDB's image path (/abc.jpg). Per profile, on this computer only:
-- never synced and not in backups.
CREATE TABLE IF NOT EXISTS title_poster_choice (
    kind TEXT NOT NULL CHECK (kind IN ('movie', 'tv')),
    tmdb_id INTEGER NOT NULL,
    file_path TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (kind, tmdb_id)
);
