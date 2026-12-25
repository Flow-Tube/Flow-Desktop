import { Fragment, useMemo, type ReactNode } from "react";
import { Check, Headphones } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { isYoutubeVideoId } from "../../lib/thumbnails";
import { usePreference } from "../../lib/usePreference";
import { parseWatchButtons, type WatchButton } from "../../lib/watchButtons";
import { useAudioOnlyVideoStore } from "../../store/useAudioOnlyVideoStore";
import { useFeedActionsStore } from "../../store/useFeedActionsStore";
import { useUiStore } from "../../store/useUiStore";
import type { VideoSummary } from "../../types/video";
import { Button } from "../ui/Button";

/** Goes on with only the sound, as the mini player's headphones do. */
export function ListenButton({ video, isLive }: { video: VideoSummary; isLive: boolean }) {
  const listening = useAudioOnlyVideoStore((state) => state.video?.videoId === video.id);
  const showToast = useUiStore((state) => state.showToast);
  // A live stream has no sound track of its own to go on with.
  if (isLive || !isYoutubeVideoId(video.id)) return null;
  const toggle = () => {
    const store = useAudioOnlyVideoStore.getState();
    if (listening) store.returnToVideo();
    else {
      store.switchCurrentVideoToAudioOnly().catch((error) => {
        console.warn("Failed to go on with only the sound", error);
        showToast({ variant: "error", message: getString("ios_widget_failed") });
      });
    }
  };
  return (
    <Button variant="tonal" aria-pressed={listening} onClick={toggle} className={listening ? "!text-primary" : ""}>
      <Headphones size={18} />
      {getString("ios_watch_button_listen")}
    </Button>
  );
}

export function MarkWatchedButton({ video }: { video: VideoSummary }) {
  const watched = useFeedActionsStore((state) => state.watchedVideoIds.has(video.id));
  const showToast = useUiStore((state) => state.showToast);
  const toggle = () => {
    const { markWatched, markUnwatched } = useFeedActionsStore.getState();
    (watched ? markUnwatched(video.id) : markWatched(video)).then(
      () => showToast({ variant: "success", message: getString(watched ? "mark_as_unwatched_toast" : "mark_as_watched_toast") }),
      () => showToast({ variant: "error", message: getString("feed_action_failed") }),
    );
  };
  return (
    <Button variant="tonal" aria-pressed={watched} onClick={toggle}>
      <Check size={18} className={watched ? "text-primary" : ""} />
      {getString(watched ? "ios_watch_button_watched" : "menu_mark_watched")}
    </Button>
  );
}

/** The buttons under a video, the ones chosen in Settings in the order chosen there. */
export function WatchButtonRow({ buttons }: { buttons: Record<WatchButton, ReactNode> }) {
  const [value] = usePreference(SETTINGS.WATCH_BUTTONS);
  const places = useMemo(() => parseWatchButtons(value), [value]);
  return places.map(({ id, shown }) => (shown ? <Fragment key={id}>{buttons[id]}</Fragment> : null));
}
