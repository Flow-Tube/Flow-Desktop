import type { OpenedStream } from "../api/mediaExt";
import { getString } from "../i18n/index";
import { languageName, primaryLanguage } from "./mediaLanguage";
import type { TitleTracks } from "./useTitlePlayback";

const EXTRA = "extra:";
/** The menu's id for the stream's own audio when its engine lists no tracks of its own. */
export const OWN_AUDIO = "own";

export function extraTrackId(index: number): string {
  return `${EXTRA}${index}`;
}

/** The extra track an audio menu id names, or `null` for the stream's own audio. */
export function extraTrackIndex(id: string): number | null {
  if (!id.startsWith(EXTRA)) return null;
  const index = Number(id.slice(EXTRA.length));
  return Number.isInteger(index) && index >= 0 ? index : null;
}

/**
 * The audio menu with a stream's extra tracks added after its own audio. The own audio is named
 * as "in the video" so the two are told apart; `extra` is the track playing, if any.
 */
export function withExtraAudio(tracks: TitleTracks, stream: OpenedStream, extra: number | null): TitleTracks {
  if (stream.audioTracks.length === 0) return tracks;
  const own =
    tracks.audio.length > 0
      ? tracks.audio
      : [
          {
            id: OWN_AUDIO,
            label: getString("titles_player_audio_in_video", languageName(stream.audioLangs[0]) ?? getString("titles_player_audio_original")),
            lang: stream.audioLangs[0] ?? null,
            forced: false,
          },
        ];
  const extras = stream.audioTracks.map((track, index) => ({
    id: extraTrackId(index),
    label: languageName(track.lang) ?? getString("titles_player_audio_number", own.length + index + 1),
    lang: track.lang,
    forced: false,
  }));
  return {
    ...tracks,
    audio: [...own, ...extras],
    audioId: extra !== null ? extraTrackId(extra) : (tracks.audioId ?? OWN_AUDIO),
  };
}

/**
 * The extra track to start on: one in the wanted language, when the stream's own audio isn't in
 * it (gupload: German video, English MP3). `null` keeps the stream's own audio.
 */
export function startingExtraTrack(stream: OpenedStream, wanted: string | null): number | null {
  const want = primaryLanguage(wanted);
  if (!want || stream.audioLangs.some((lang) => primaryLanguage(lang) === want)) return null;
  const index = stream.audioTracks.findIndex((track) => primaryLanguage(track.lang) === want);
  return index >= 0 ? index : null;
}
