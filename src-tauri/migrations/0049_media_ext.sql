-- Movies & TV source lists and the extensions installed from them. Both belong to the install,
-- not a profile: they live in Default's database and are read through db::device::pool. Never
-- synced or backed up.

CREATE TABLE IF NOT EXISTS ext_repo (
    url TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    key_id TEXT NOT NULL,
    pubkey TEXT NOT NULL,
    added_at INTEGER NOT NULL,
    last_checked INTEGER,
    last_error TEXT,
    last_error_kind TEXT
);

CREATE TABLE IF NOT EXISTS ext_installed (
    id TEXT PRIMARY KEY,
    repo_url TEXT NOT NULL,
    version TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('provider', 'extractor')),
    manifest_json TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    overrides_json TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 0,
    priority INTEGER NOT NULL DEFAULT 0,
    status TEXT,
    installed_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ext_installed_repo ON ext_installed(repo_url);
