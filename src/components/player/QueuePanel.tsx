import { useMemo, useRef } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronUp,
  ListVideo,
  Repeat,
  Shuffle,
} from "lucide-react";
import {
  DndContext,
  closestCenter,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useNavigate } from "react-router-dom";

import { getString } from "../../lib/i18n/index";
import { queueNumbers } from "../../lib/player/queueNumbers";
import { useFollowRow } from "../../lib/player/useFollowRow";
import { useNowPlayingRowStyle } from "../../lib/useNowPlayingRowStyle";
import { WATCH_LATER_PLAYLIST_ID, moveStoredPlaylistTrack } from "../../lib/playlistLibrary";
import { removeVideoFromQueuePlaylist } from "../../lib/queuePlaylistEdits";
import { resolveDragMove, useListDragSensors } from "../../lib/sortableList";
import { usePlayerStore, type RepeatMode } from "../../store/usePlayerStore";
import { notePlayStarted } from "../../store/usePrivatePlayStore";
import type { VideoSummary } from "../../types/video";
import { QueueRow } from "./QueueRow";

const repeatLabels: Record<RepeatMode, string> = {
  none: getString("queue_repeat_off"),
  all: getString("queue_repeat_all"),
  one: getString("queue_repeat_one"),
};

export function QueuePanel() {
  const navigate = useNavigate();
  const queue = usePlayerStore((state) => state.queue);
  const currentIndex = usePlayerStore((state) => state.currentIndex);
  const playlistContext = usePlayerStore((state) => state.playlistContext);
  const manualQueueIds = usePlayerStore((state) => state.manualQueueIds);
  const repeatMode = usePlayerStore((state) => state.repeatMode);
  const isShuffle = usePlayerStore((state) => state.isShuffle);
  const setIsQueuePanelOpen = usePlayerStore((state) => state.setIsQueuePanelOpen);
  const playQueueItem = usePlayerStore((state) => state.playQueueItem);
  const removeFromQueue = usePlayerStore((state) => state.removeFromQueue);
  const detachFromPlaylist = usePlayerStore((state) => state.detachFromPlaylist);
  const leavingQueueId = usePlayerStore((state) => state.leavingQueueId);
  const moveQueueItem = usePlayerStore((state) => state.moveQueueItem);
  const clearUpcoming = usePlayerStore((state) => state.clearUpcoming);
  const cycleRepeatMode = usePlayerStore((state) => state.cycleRepeatMode);
  const toggleShuffle = usePlayerStore((state) => state.toggleShuffle);

  const playPicked = (index: number) => {
    // Picking another video is starting it, so it is recorded even after one played incognito.
    if (index !== currentIndex) notePlayStarted("video", queue[index]?.id);
    playQueueItem(index);
  };

  const upcomingCount = Math.max(0, queue.length - currentIndex - 1);

  // Hand-added items sit in the queue but aren't part of the playlist, nor is a playing one taken out of it.
  const isPlaylistItem = (item: VideoSummary) => !manualQueueIds.has(item.id) && item.id !== leavingQueueId;
  const leavesPlaylist = (item: VideoSummary) => Boolean(playlistContext?.editable) && isPlaylistItem(item);
  // A playlist's rows carry the numbers its "9 / 60" counts; a plain queue numbers every row.
  const { numbers, position, total } = queueNumbers(queue, currentIndex, playlistContext ? isPlaylistItem : () => true);

  // Any queue can be dragged; the move is saved to the playlist only in Manual order with shuffle off.
  const canReorderPlaylist = Boolean(playlistContext?.reorderable) && !isShuffle;

  const sensors = useListDragSensors();
  const sortableIds = useMemo(() => queue.map((item) => item.id), [queue]);

  const listRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const current = queue[currentIndex];
  const playingStyle = useNowPlayingRowStyle(current?.thumbnailUrl, listRef);
  const { away, jump } = useFollowRow(listRef, current?.id ?? null, draggingRef);

  const handleDragEnd = (event: DragEndEvent) => {
    draggingRef.current = false;
    const move = resolveDragMove(event, sortableIds);
    if (!move) return;
    moveQueueItem(move[0], move[1]);
    if (!playlistContext || !canReorderPlaylist) return;

    const nextQueue = usePlayerStore.getState().queue;
    const moved = nextQueue[move[1]];
    if (!moved || !isPlaylistItem(moved)) return;
    // Saved after its new neighbour, not as the whole queue, so edits made to the playlist meanwhile survive.
    const anchor = nextQueue.slice(0, move[1]).reverse().find(isPlaylistItem);
    moveStoredPlaylistTrack(playlistContext.id, moved.id, anchor?.id ?? null).catch((error) => {
      console.warn("Failed to reorder stored playlist", error);
    });
  };

  const handleRemove = (index: number) => {
    const removed = queue[index];
    if (!removed) return;
    const fromPlaylist = playlistContext && leavesPlaylist(removed) ? playlistContext : null;
    // The playing video keeps playing: it only leaves its playlist, and the queue once playback moves on.
    if (index === currentIndex) {
      if (!fromPlaylist) return;
      detachFromPlaylist(removed.id);
    } else {
      removeFromQueue(index);
    }
    if (fromPlaylist) void removeVideoFromQueuePlaylist(fromPlaylist, removed, index);
  };

  return (
    <section className="flex h-full w-full flex-col overflow-hidden rounded-2xl surface-panel text-chrome-neutral-100">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-outline-soft px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ListVideo className="h-4 w-4 shrink-0 text-chrome-neutral-400" />
            <h2 className="truncate text-base font-medium text-chrome-neutral-100">
              {playlistContext ? playlistContext.title : getString("queue_title")}
            </h2>
          </div>
          {playlistContext ? (
            <div className="mt-0.5 flex items-center gap-2">
              <span className="font-mono text-xs text-chrome-neutral-500">
                {getString("queue_playlist_position", Math.max(1, position), total)}
              </span>
              <button
                type="button"
                onClick={() =>
                  navigate(
                    playlistContext.id === WATCH_LATER_PLAYLIST_ID
                      ? "/watch-later"
                      : `/playlist/${playlistContext.id}`,
                  )
                }
                className="text-xs font-medium text-[var(--color-primary)] transition-opacity duration-200 ease-out hover:opacity-80"
              >
                {getString("queue_view_playlist")}
              </button>
            </div>
          ) : (
            <p className="mt-0.5 font-mono text-xs text-chrome-neutral-500">
              {getString("queue_upcoming_count", upcomingCount)}
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label={getString("close")}
          onClick={() => setIsQueuePanelOpen(false)}
          className="grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100"
        >
          <ChevronUp size={18} />
        </button>
      </header>

      <div className="flex shrink-0 items-center gap-2 border-b border-outline-soft px-4 py-3">
        <button
          type="button"
          onClick={cycleRepeatMode}
          title={repeatLabels[repeatMode]}
          className={`flex h-9 items-center gap-2 rounded-full px-3 text-xs font-medium transition-colors duration-200 ease-out ${
            repeatMode === "none"
              ? "bg-surface-container-high text-chrome-neutral-300 hover:bg-surface-container-highest"
              : "bg-[var(--color-primary)] text-[var(--color-on-primary)]"
          }`}
        >
          <Repeat size={15} />
          {repeatMode === "one" ? "1" : repeatLabels[repeatMode]}
        </button>
        <button
          type="button"
          onClick={toggleShuffle}
          className={`flex h-9 items-center gap-2 rounded-full px-3 text-xs font-medium transition-colors duration-200 ease-out ${
            isShuffle
              ? "bg-[var(--color-primary)] text-[var(--color-on-primary)]"
              : "bg-surface-container-high text-chrome-neutral-300 hover:bg-surface-container-highest"
          }`}
        >
          <Shuffle size={15} />
          {getString("shuffle")}
        </button>
        <button
          type="button"
          onClick={clearUpcoming}
          disabled={upcomingCount === 0}
          className="ms-auto rounded-full px-3 py-2 text-xs font-medium text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-200 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {getString("queue_clear_upcoming")}
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        <div ref={listRef} className="h-full overflow-y-auto">
          {queue.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <ListVideo className="h-8 w-8 text-chrome-neutral-600" />
              <p className="mt-3 text-sm font-medium text-chrome-neutral-300">{getString("queue_empty")}</p>
              <p className="mt-1 text-xs text-chrome-neutral-500">{getString("queue_empty_body")}</p>
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={() => {
                draggingRef.current = true;
              }}
              onDragCancel={() => {
                draggingRef.current = false;
              }}
              onDragEnd={handleDragEnd}
            >
              <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
                <div className="divide-y divide-outline-soft">
                  {queue.map((video, index) => (
                    <QueueRow
                      key={video.id}
                      video={video}
                      index={index}
                      number={numbers[index] ?? null}
                      isCurrent={index === currentIndex}
                      playingStyle={index === currentIndex ? playingStyle : undefined}
                      isManual={manualQueueIds.has(video.id)}
                      canRemove={index !== currentIndex || leavesPlaylist(video)}
                      onPlay={playPicked}
                      onRemove={handleRemove}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>
        {away ? (
          <button
            type="button"
            onClick={jump}
            className={`absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-surface-container-highest px-3 py-2 text-xs font-semibold text-chrome-neutral-100 outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              away === "above" ? "top-3" : "bottom-3"
            }`}
          >
            {away === "above" ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
            {getString("queue_now_playing")}
            {numbers[currentIndex] ? <span className="tabular-nums">{numbers[currentIndex]}</span> : null}
          </button>
        ) : null}
      </div>
    </section>
  );
}

export default QueuePanel;
