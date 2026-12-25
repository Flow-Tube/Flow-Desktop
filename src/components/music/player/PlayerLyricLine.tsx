import { SETTINGS } from "../../../lib/settings/schema";
import { useBoolPref } from "../../../lib/usePreference";
import type { SongItem } from "../../../types/music";
import { MiniLyricsLine } from "../dock/MiniLyricsLine";

/** The line being sung, above the song's title. Its room stays empty between lines, so nothing moves. */
export function PlayerLyricLine({ track }: { track: SongItem }) {
  const [shown] = useBoolPref(SETTINGS.MUSIC_PLAYER_LYRIC_LINE);
  if (!shown) return null;
  return (
    <div className="mb-1.5">
      <MiniLyricsLine track={track} artist="" />
    </div>
  );
}
