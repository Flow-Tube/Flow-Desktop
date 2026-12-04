-- Movies & TV continue watching: when the viewer removed a title from the shelf. It shows again
-- once anything of that title is played after this time. Per profile, never synced.
ALTER TABLE title_progress ADD COLUMN dismissed_at INTEGER;
