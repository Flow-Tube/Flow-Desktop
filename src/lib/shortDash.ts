import type { MediaPlayerClass } from "dashjs";
import { createProxiedDashPlayer } from "./dashSetup";
import { allVideoRepresentations } from "./dashVideoTrack";
import type { AudioTrack, StreamVariant } from "../types/video";

/** What a Short plays from its manifest; null leaves the choice to dash.js. */
export interface ShortDashTracks {
  video: Pick<StreamVariant, "id" | "bitrate" | "mimeType"> | null;
  audio: Pick<AudioTrack, "id" | "mimeType"> | null;
}

const codecOf = (mimeType?: string | null): string => {
  const [container, codecs = ""] = (mimeType ?? "").split(/;\s*codecs=/);
  return `${container} ${codecs.replace(/"/g, "").split(".")[0]}`;
};

/**
 * Tracks with another key need a new player. dash.js 5.3 can move a playing one to another codec,
 * but on a seek right after that it appends the new codec's header before it calls changeType(),
 * and the browser then refuses the data.
 */
export const shortDashCodecs = ({ video, audio }: ShortDashTracks): string =>
  `${codecOf(video?.mimeType)}|${codecOf(audio?.mimeType)}`;

type DashTrack = ReturnType<MediaPlayerClass["getTracksFor"]>[number];

const isChosen = (track: DashTrack, { video, audio }: ShortDashTracks): boolean =>
  track.type === "audio"
    ? !!audio && String(track.id) === `audio-${audio.id}`
    : !!video && allVideoRepresentations([track]).some(({ id }) => id === video.id);

/**
 * A player for one Short that starts on the chosen quality and language. The quality stays put, as
 * it does for a Short played from plain files, so what the viewer or the settings picked is kept.
 */
export function createShortDashPlayer(dashUrl: string, chosen: ShortDashTracks): MediaPlayerClass {
  const player = createProxiedDashPlayer(dashUrl, {
    // Kept behind the playhead so most Shorts loop without loading again.
    buffer: { bufferToKeep: 60, bufferTimeDefault: 12 },
    abr: {
      autoSwitchBitrate: { video: !chosen.video, audio: false },
      // The highest quality within it, so the first segment is already the chosen one.
      ...(chosen.video?.bitrate ? { initialBitrate: { video: Math.ceil(chosen.video.bitrate / 1000) } } : {}),
    },
  });
  player.setCustomInitialTrackSelectionFunction((tracks) => {
    const matching = tracks.filter((track) => isChosen(track, chosen));
    return matching.length > 0 ? matching : tracks;
  });
  return player;
}

/** Moves a playing Short to the chosen quality and language, leaving what already plays alone. */
export function selectShortDashTracks(player: MediaPlayerClass, chosen: ShortDashTracks): void {
  const { video } = chosen;
  if (
    video &&
    player.getCurrentRepresentationForType("video")?.id !== video.id &&
    player.getTracksFor("video").some((track) => isChosen(track, chosen))
  ) {
    player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: false } } } });
    player.setRepresentationForTypeById("video", video.id, false);
  }
  const audio = player.getTracksFor("audio").find((track) => isChosen(track, chosen));
  if (audio && player.getCurrentTrackFor("audio")?.id !== audio.id) player.setCurrentTrack(audio);
}
