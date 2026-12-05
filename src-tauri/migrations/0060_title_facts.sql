-- Facts about a saved Movies & TV title that its library row doesn't keep: runtime, genres,
-- companies, language and the streaming services in the content country. Pick for me and
-- dynamic lists filter on them. Read from the details TMDB already sent, refreshed after a
-- week since services change. A disposable cache: never synced or backed up.
CREATE TABLE IF NOT EXISTS title_facts (
    title_id   TEXT PRIMARY KEY NOT NULL,
    region     TEXT NOT NULL,
    facts      TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
);
