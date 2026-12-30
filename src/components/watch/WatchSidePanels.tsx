import { createPortal } from "react-dom";
import { Suspense, lazy, useEffect, type ReactNode } from "react";
import { ChevronDown, ListVideo, MessageSquareText } from "lucide-react";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useFullscreenPanelHost } from "../../lib/fullscreenPanelHost";
import { useLingeringValue } from "../../lib/useLingeringValue";
import { motionMs } from "../../lib/motion";
import { seekToTime } from "../../lib/playerSeek";
import { useCaptionsWithLocal } from "../../lib/localSubtitles";
import { Chapters } from "../player/chapters";
import { QueuePanel } from "../player/QueuePanel";
import { getString } from "../../lib/i18n/index";
import { LiveChat } from "./LiveChat";
import { WatchTabs } from "./WatchTabs";
import type { VideoChapter } from "../../types/video";

const CommentsSection = lazy(() => import("./CommentsSection"));

const SIDEBAR_PANEL = "h-[min(720px,calc(100vh-140px-var(--app-tabbar-height,0px)))] min-h-[450px] w-full shrink-0";

interface WatchSidePanelsProps {
  videoId: string;
  /** Set when the video has a live chat or a chat replay to show. */
  chat: { isReplay: boolean } | null;
  commentsAvailable: boolean;
  chapters: VideoChapter[];
  autoChapters: boolean;
  videoThumbnail?: string;
  /**
   * With the "Tabs beside the player" layout, the page's own sections to show as tabs next to
   * these panels. A section left out isn't a tab; one given as null is a tab with nothing in it yet.
   */
  tabs?: { info?: ReactNode; comments?: ReactNode; related?: ReactNode };
}

/*
  Live chat, the queue and chapters with the transcript. In the sidebar as before; in
  fullscreen, whichever one was opened there moves into the panel beside the video,
  and stays drawn while that panel slides shut.
*/
export function WatchSidePanels({ videoId, chat, commentsAvailable, chapters, autoChapters, videoThumbnail, tabs }: WatchSidePanelsProps) {
  const isFullscreen = usePlayerStore((s) => s.isVideoFullscreen);
  const fullscreenPanel = usePlayerStore((s) => s.fullscreenPanel);
  const setFullscreenPanel = usePlayerStore((s) => s.setFullscreenPanel);
  const isChaptersPanelOpen = usePlayerStore((s) => s.isChaptersPanelOpen);
  const setIsChaptersPanelOpen = usePlayerStore((s) => s.setIsChaptersPanelOpen);
  const isQueuePanelOpen = usePlayerStore((s) => s.isQueuePanelOpen);
  const setIsQueuePanelOpen = usePlayerStore((s) => s.setIsQueuePanelOpen);
  const queueLength = usePlayerStore((s) => s.queue.length);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const playlistContext = usePlayerStore((s) => s.playlistContext);
  const queueAvailable = queueLength > 1 || playlistContext !== null;
  const upcomingCount = Math.max(0, queueLength - currentIndex - 1);
  const setIsLiveChatAvailable = usePlayerStore((s) => s.setIsLiveChatAvailable);
  const setIsCommentsAvailable = usePlayerStore((s) => s.setIsCommentsAvailable);
  const captions = useCaptionsWithLocal(videoId, usePlayerStore((s) => s.captions));
  const isLiveChatOpen = usePlayerStore((s) => s.isLiveChatOpen);
  const setIsLiveChatOpen = usePlayerStore((s) => s.setIsLiveChatOpen);
  const host = useFullscreenPanelHost();
  const shownPanel = useLingeringValue(isFullscreen ? fullscreenPanel : null, motionMs("--motion-panel"));

  const chatAvailable = chat !== null;
  useEffect(() => {
    setIsLiveChatAvailable(chatAvailable);
    return () => setIsLiveChatAvailable(false);
  }, [chatAvailable, setIsLiveChatAvailable]);
  useEffect(() => {
    setIsCommentsAvailable(commentsAvailable);
    return () => setIsCommentsAvailable(false);
  }, [commentsAvailable, setIsCommentsAvailable]);
  // A link in the panel can leave the watch page while the video stays fullscreen.
  useEffect(() => () => setFullscreenPanel(null), [setFullscreenPanel]);

  const chaptersPanel = (
    <Chapters
      chapters={chapters}
      autoChapters={autoChapters}
      captions={captions}
      videoId={videoId}
      onClose={() => setIsChaptersPanelOpen(false)}
      videoThumbnail={videoThumbnail}
      seekTo={seekToTime}
    />
  );

  const fullscreenContent = () => {
    if (!isFullscreen || !host) return null;
    const content =
      shownPanel === "chapters" ? chaptersPanel
      : shownPanel === "queue" ? <QueuePanel />
      : shownPanel === "chat" && chat ? (
        <LiveChat videoId={videoId} isReplay={chat.isReplay} fill onClose={() => setFullscreenPanel(null)} />
      )
      : shownPanel === "comments" ? (
        <Suspense fallback={null}>
          <CommentsSection videoId={videoId} fill onClose={() => setFullscreenPanel(null)} />
        </Suspense>
      )
      : null;
    return content ? createPortal(<div className="h-full">{content}</div>, host) : null;
  };

  if (tabs) {
    // The tabs stay mounted in fullscreen so loaded comments survive it; only one live chat is drawn.
    return (
      <>
        <WatchTabs
          videoId={videoId}
          chatIsReplay={chat?.isReplay}
          panels={{
            ...tabs,
            chapters: chapters.length > 0 || captions.length > 0 ? chaptersPanel : undefined,
            chat: chat
              ? isFullscreen
                ? null
                : <LiveChat videoId={videoId} isReplay={chat.isReplay} fill onClose={() => setIsLiveChatOpen(false)} />
              : undefined,
            queue: queueAvailable ? <QueuePanel /> : undefined,
          }}
        />
        {fullscreenContent()}
      </>
    );
  }

  if (isFullscreen && host) return fullscreenContent();

  return (
    <>
      {chat &&
        (isLiveChatOpen ? (
          <LiveChat videoId={videoId} isReplay={chat.isReplay} onClose={() => setIsLiveChatOpen(false)} />
        ) : (
          // The player's chat button can be hidden in Settings, so a closed chat keeps a way back here.
          <button
            type="button"
            onClick={() => setIsLiveChatOpen(true)}
            className="flex w-full shrink-0 items-center justify-center gap-2 rounded-full border border-chrome-neutral-800 bg-surface-container-low px-4 py-2.5 text-sm font-medium text-chrome-neutral-200 transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <MessageSquareText size={16} />
            {getString(chat.isReplay ? "live_chat_replay_show" : "live_chat_show")}
          </button>
        ))}
      {queueAvailable &&
        (isQueuePanelOpen ? (
          <div className={SIDEBAR_PANEL}>
            <QueuePanel />
          </div>
        ) : (
          <button
            type="button"
            data-testid="collapsed-queue-bar"
            onClick={() => setIsQueuePanelOpen(true)}
            className="flex w-full shrink-0 items-center justify-between gap-3 rounded-2xl surface-panel px-4 py-3.5 text-start text-chrome-neutral-100 transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <ListVideo className="h-4 w-4 shrink-0 text-chrome-neutral-400" />
              <div className="min-w-0">
                <span className="block truncate text-sm font-medium text-chrome-neutral-100">
                  {playlistContext ? playlistContext.title : getString("queue_title")}
                </span>
                <span className="block font-mono text-xs text-chrome-neutral-500">
                  {playlistContext
                    ? getString("queue_playlist_position", Math.max(1, currentIndex + 1), Math.max(1, queueLength))
                    : getString("queue_upcoming_count", upcomingCount)}
                </span>
              </div>
            </div>
            <ChevronDown size={18} className="shrink-0 text-chrome-neutral-400" />
          </button>
        ))}
      {isChaptersPanelOpen && <div className={SIDEBAR_PANEL}>{chaptersPanel}</div>}
    </>
  );
}
