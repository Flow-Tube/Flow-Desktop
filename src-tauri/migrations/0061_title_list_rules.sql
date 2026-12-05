-- Dynamic lists: a list with rules works out its titles when it opens instead of holding them.
-- The rules are JSON (filters, a kind, the viewer's services, where to look and whether to hide
-- finished titles). NULL is an ordinary list. In master backups with the list, never synced.
ALTER TABLE title_lists ADD COLUMN rules TEXT;
