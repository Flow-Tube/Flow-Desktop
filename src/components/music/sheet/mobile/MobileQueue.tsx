import { useRef, type ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { motion } from "framer-motion";
import { ArrowDownToLine, Infinity as InfinityIcon, ListStart, Loader2, Menu, Repeat, Repeat1, Shuffle, X } from "lucide-react";

import { getString } from "../../../../lib/i18n/index";
import { artistsText } from "../../../../lib/musicFormat";
import {
  DEFAULT_LEFT_SWIPE,
  DEFAULT_RIGHT_SWIPE,
  leavesList,
  parseQueueSwipeAction,
  swipeActionFor,
  type QueueSwipeAction,
} from "../../../../lib/queueRowSwipe";
import { SETTINGS } from "../../../../lib/settings/schema";
import { usePreference } from "../../../../lib/usePreference";
import { useQueueRowSwipe } from "../../../../lib/useQueueRowSwipe";
import { useMusicHiddenFilter } from "../../../../store/useMusicActionsStore";
import { selectRadioOn, useMusicPlayerStore } from "../../../../store/useMusicPlayerStore";
import { useUiStore } from "../../../../store/useUiStore";
import type { SongItem } from "../../../../types/music";
import { MusicArtwork } from "../../MusicArtwork";
import { GlassIsland } from "./GlassIslands";

const videoIdOf = (track: SongItem): string => track.videoId ?? track.id;
const DIM = "text-[color-mix(in_srgb,var(--player-ink)_64%,transparent)]";

const SWIPE_ICON: Record<QueueSwipeAction, ReactNode> = {
  PLAY_NEXT: <ListStart className="h-5 w-5" />,
  MOVE_TO_END: <ArrowDownToLine className="h-5 w-5" />,
  REMOVE: <X className="h-5 w-5" />,
};

/** Shuffle, repeat and autoplay, then what plays next: drag a row by its handle or swipe it. */
export function MobileQueue() {
  const queue = useMusicPlayerStore((s) => s.queue);
  const currentIndex = useMusicPlayerStore((s) => s.currentIndex);
  const isShuffle = useMusicPlayerStore((s) => s.isShuffle);
  const repeatMode = useMusicPlayerStore((s) => s.repeatMode);
  const radioOn = useMusicPlayerStore(selectRadioOn);
  const radioLoading = useMusicPlayerStore((s) => s.radioLoading);
  const radioExhausted = useMusicPlayerStore((s) => s.radioExhausted);
  const { _loadIndex, removeFromQueue, reorderQueue, clearQueue, undoQueueEdit, toggleRadio, toggleShuffle, cycleRepeat } =
    useMusicPlayerStore.getState();
  const showToast = useUiStore((s) => s.showToast);
  const isHidden = useMusicHiddenFilter();
  const [leftSetting] = usePreference(SETTINGS.MUSIC_QUEUE_SWIPE_LEFT);
  const [rightSetting] = usePreference(SETTINGS.MUSIC_QUEUE_SWIPE_RIGHT);
  const leftSwipe = parseQueueSwipeAction(leftSetting, DEFAULT_LEFT_SWIPE);
  const rightSwipe = parseQueueSwipeAction(rightSetting, DEFAULT_RIGHT_SWIPE);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const upcoming = queue.map((track, index) => ({ track, index })).filter(({ track, index }) => index > currentIndex && !isHidden(track));

  // A played song can be queued again, so rows are found among the upcoming ones.
  const indexOf = (id: unknown) => upcoming.find(({ track }) => videoIdOf(track) === id)?.index;
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = indexOf(active.id);
    const to = indexOf(over.id);
    if (from !== undefined && to !== undefined) reorderQueue(from, to);
  };

  const offerUndo = (message: string) =>
    showToast({ message, durationMs: 5000, actions: [{ label: getString("undo"), onSelect: undoQueueEdit }] });
  const act = (index: number, action: QueueSwipeAction) => {
    if (action === "PLAY_NEXT") reorderQueue(index, currentIndex + 1);
    else if (action === "MOVE_TO_END") reorderQueue(index, queue.length - 1);
    else {
      removeFromQueue(index);
      offerUndo(getString("music_queue_removed_toast"));
    }
  };
  const clear = () => {
    clearQueue();
    offerUndo(getString("music_queue_cleared_toast"));
  };

  const repeating = repeatMode !== "none";
  const icon = "h-5 w-5";
  return (
    <div data-sheet-drag-ignore className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 gap-2.5 pt-4">
        <GlassIsland
          id="shuffle"
          className="h-11 flex-1"
          items={[
            {
              id: "shuffle",
              label: getString("music_shuffle"),
              symbol: "shuffle",
              size: 17,
              selected: isShuffle,
              icon: <Shuffle className={icon} />,
              onPress: toggleShuffle,
            },
          ]}
        />
        <GlassIsland
          id="repeat"
          className="h-11 flex-1"
          items={[
            {
              id: "repeat",
              label: getString(repeatMode === "one" ? "music_repeat_one" : "music_repeat"),
              symbol: repeatMode === "one" ? "repeat.1" : "repeat",
              size: 17,
              selected: repeating,
              icon: repeatMode === "one" ? <Repeat1 className={icon} /> : <Repeat className={icon} />,
              onPress: cycleRepeat,
            },
          ]}
        />
        <GlassIsland
          id="autoplay"
          className="h-11 flex-1"
          items={[
            {
              id: "autoplay",
              label: getString("music_autoplay"),
              symbol: "infinity",
              size: 17,
              selected: radioOn,
              icon: <InfinityIcon className={icon} />,
              onPress: toggleRadio,
            },
          ]}
        />
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 pb-1.5 pt-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--player-ink)]">
            {getString("music_up_next")}
            {radioOn && radioLoading && <Loader2 className={`h-4 w-4 animate-spin ${DIM}`} />}
          </h2>
          {radioOn && <p className={`line-clamp-2 text-[13px] leading-snug ${DIM}`}>{getString("music_autoplay_desc")}</p>}
        </div>
        {upcoming.length > 0 && (
          <GlassIsland
            id="clear-queue"
            className="h-9 w-[72px]"
            items={[{ id: "clear-queue", label: getString("music_clear_queue"), text: getString("music_clear_queue"), onPress: clear }]}
          />
        )}
      </div>

      <div className="-mx-2 min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-2 pb-6 [mask-image:linear-gradient(to_bottom,black_calc(100%-36px),transparent)]">
        {upcoming.length > 0 ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={upcoming.map(({ track }) => videoIdOf(track))} strategy={verticalListSortingStrategy}>
              {upcoming.map(({ track, index }) => (
                <QueueRow
                  key={videoIdOf(track)}
                  track={track}
                  leftSwipe={leftSwipe}
                  rightSwipe={rightSwipe}
                  onPlay={() => void _loadIndex(index)}
                  onAction={(action) => act(index, action)}
                />
              ))}
            </SortableContext>
          </DndContext>
        ) : (
          <div className={`px-4 py-10 text-center text-sm ${DIM}`}>
            <p>{getString(radioOn && radioExhausted ? "music_radio_ran_out" : "music_queue_empty")}</p>
            <p className="mt-1 text-[13px]">
              {radioOn ? (radioExhausted ? getString("music_radio_ran_out_hint") : null) : getString("music_queue_autoplay_hint")}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

interface QueueRowProps {
  track: SongItem;
  leftSwipe: QueueSwipeAction;
  rightSwipe: QueueSwipeAction;
  onPlay: () => void;
  onAction: (action: QueueSwipeAction) => void;
}

function QueueRow({ track, leftSwipe, rightSwipe, onPlay, onAction }: QueueRowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: videoIdOf(track),
  });
  const rowRef = useRef<HTMLDivElement | null>(null);
  const swipe = useQueueRowSwipe(
    !isDragging,
    () => rowRef.current?.offsetWidth ?? 0,
    (towardsLeft) => leavesList(towardsLeft ? leftSwipe : rightSwipe),
    (towardsLeft) => onAction(towardsLeft ? leftSwipe : rightSwipe),
  );
  const action = swipe.side === 0 ? null : swipeActionFor(swipe.side, leftSwipe, rightSwipe);

  return (
    <div
      ref={(node) => {
        setNodeRef(node);
        rowRef.current = node;
      }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`relative ${isDragging ? "z-10 opacity-80" : ""}`}
    >
      {action && (
        <div
          aria-hidden="true"
          className={`absolute inset-y-1 flex w-full items-center rounded-2xl px-5 text-chrome-white ${
            action === "REMOVE" ? "bg-error" : "bg-chrome-white/20"
          } ${swipe.side < 0 ? "justify-end" : ""} ${swipe.targeted ? "opacity-100" : "opacity-60"}`}
        >
          {SWIPE_ICON[action]}
        </div>
      )}
      <motion.div style={{ x: swipe.x }} {...swipe.bind} className="relative flex h-[62px] touch-pan-y select-none items-center gap-3">
        <button type="button" onClick={onPlay} className="flex h-full min-w-0 flex-1 items-center gap-3 text-start">
          <MusicArtwork src={track.thumbnail} alt="" className="h-12 w-12 shrink-0 rounded-lg" />
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block truncate text-base font-medium text-[var(--player-ink)]">
              {track.title}
            </span>
            <span dir="auto" className={`block truncate text-sm ${DIM}`}>
              {artistsText(track.artists)}
            </span>
          </span>
        </button>
        <button
          type="button"
          data-drag-handle
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={getString("music_drag_to_reorder")}
          className="grid h-11 w-9 shrink-0 touch-none place-items-center text-[color-mix(in_srgb,var(--player-ink)_44%,transparent)]"
        >
          <Menu className="h-5 w-5" strokeWidth={1.8} />
        </button>
      </motion.div>
    </div>
  );
}
