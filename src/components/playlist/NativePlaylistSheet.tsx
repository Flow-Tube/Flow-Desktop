import { getString } from "../../lib/i18n/index";
import { useNativeListSheet } from "../../lib/nativeListSheet";
import { storedPlaylistToCardSummary, WATCH_LATER_PLAYLIST_ID } from "../../lib/playlistLibrary";
import type { PlaylistChoice } from "../../lib/useVideoPlaylistMembership";
import type { VideoSummary } from "../../types/video";

const HEIGHT = 440;

interface NativePlaylistSheetProps {
  video: VideoSummary;
  loaded: boolean;
  choices: PlaylistChoice[];
  onToggle: (playlistId: string) => void;
  onCreate: (name: string) => void;
  onClose: () => void;
}

/** "Save to" on iOS: a glass sheet that stays open while playlists are switched on and off. */
export function NativePlaylistSheet({ video, loaded, choices, onToggle, onCreate, onClose }: NativePlaylistSheetProps) {
  useNativeListSheet(
    {
      title: getString("playlist_save_modal_title"),
      subtitle: video.title,
      height: HEIGHT,
      footer: {
        id: "create",
        label: getString("playlist_add_modal_create"),
        symbol: "plus",
        placeholder: getString("playlist_name_placeholder"),
        confirm: getString("playlist_create"),
        onSubmit: onCreate,
      },
      empty: loaded ? { title: getString("playlist_add_modal_empty") } : null,
      sections: [
        {
          id: "playlists",
          rows: choices.map(({ playlist, saved }) => {
            const summary = storedPlaylistToCardSummary(playlist);
            return {
              id: playlist.id,
              title: summary.title,
              subtitle: summary.videoCountText ?? undefined,
              image: summary.thumbnailUrl ?? (playlist.id === WATCH_LATER_PLAYLIST_ID ? video.thumbnailUrl : null),
              symbol: "list.bullet",
              shape: "square" as const,
              mark: saved ? ("on" as const) : ("off" as const),
              onPress: () => onToggle(playlist.id),
            };
          }),
        },
      ],
    },
    onClose,
  );
  return null;
}
