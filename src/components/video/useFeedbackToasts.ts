import { useMemo } from "react";

import { getString } from "../../lib/i18n/index";
import { cleanChannelId, useFeedActionsStore } from "../../store/useFeedActionsStore";
import { useUiStore, type ShowToastOptions } from "../../store/useUiStore";
import type { VideoSummary } from "../../types/video";

export interface FeedbackToasts {
  moreLikeThis: (video: VideoSummary) => Promise<void>;
  markWatched: (video: VideoSummary) => Promise<void>;
  notInterested: (video: VideoSummary) => Promise<void>;
  blockChannel: (video: VideoSummary) => Promise<void>;
}

/**
 * The feed feedback a video or Shorts menu offers, each confirmed by a toast once it is saved, or
 * an error toast when it isn't. Undo is offered only where Desktop can really reverse the action:
 * a lesson the brain took from Not interested or More like this has no way back.
 */
export function useFeedbackToasts(): FeedbackToasts {
  const showToast = useUiStore((s) => s.showToast);
  const moreLikeThis = useFeedActionsStore((s) => s.moreLikeThis);
  const markWatched = useFeedActionsStore((s) => s.markWatched);
  const markUnwatched = useFeedActionsStore((s) => s.markUnwatched);
  const notInterested = useFeedActionsStore((s) => s.notInterested);
  const blockChannel = useFeedActionsStore((s) => s.blockChannel);
  const unblockChannel = useFeedActionsStore((s) => s.unblockChannel);

  return useMemo(() => {
    const failed = () => showToast({ variant: "error", message: getString("feed_action_failed") });
    const undo = (reverse: () => Promise<void>) => [
      { label: getString("undo"), onSelect: () => void reverse().catch(failed) },
    ];
    const saveThenToast = async (action: () => Promise<void>, toast: ShowToastOptions) => {
      try {
        await action();
      } catch {
        failed();
        return;
      }
      showToast({ variant: "success", ...toast });
    };

    return {
      moreLikeThis: (video) =>
        saveThenToast(() => moreLikeThis(video), { message: getString("shorts_showing_more_like_this") }),
      markWatched: (video) =>
        saveThenToast(() => markWatched(video), {
          message: getString("mark_as_watched_toast"),
          actions: undo(() => markUnwatched(video.id)),
        }),
      notInterested: (video) =>
        saveThenToast(() => notInterested(video), { message: getString("shorts_not_interested") }),
      blockChannel: (video) => {
        const name = video.channelName?.trim();
        return saveThenToast(() => blockChannel(video), {
          message: name ? getString("feed_channel_blocked_toast", name) : getString("shorts_channel_not_recommended"),
          actions: undo(() => unblockChannel(cleanChannelId(video.channelId))),
        });
      },
    };
  }, [showToast, moreLikeThis, markWatched, markUnwatched, notInterested, blockChannel, unblockChannel]);
}
