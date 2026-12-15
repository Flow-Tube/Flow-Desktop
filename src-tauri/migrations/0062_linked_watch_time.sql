-- Daily watch time from linked devices (the `watch_time` sync collection): one row per device ledger
-- per local day, merged by keeping the larger time of each kind. A device's own days stay in
-- `recap_months`; these only add to the recap and the Wellbeing chart.
CREATE TABLE IF NOT EXISTS linked_watch_time (
    ledger TEXT NOT NULL,
    date TEXT NOT NULL,
    device TEXT NOT NULL,
    video_ms INTEGER NOT NULL,
    music_ms INTEGER NOT NULL,
    hlc TEXT NOT NULL,
    PRIMARY KEY (ledger, date)
);

-- This profile's ledger id, the key its own days travel under. It goes with the recap in backups,
-- so a device that joins again with new keys sends its days under the same id.
CREATE TABLE IF NOT EXISTS recap_ledger (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    ledger TEXT NOT NULL
);
