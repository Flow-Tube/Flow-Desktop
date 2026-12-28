import { getString } from "../../lib/i18n/index";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { ListChecks, Search, X } from "lucide-react";
import {
  DndContext,
  closestCenter,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { resolveDragMove, sortableRowStyle, useListDragSensors } from "../../lib/sortableList";
import { LIST_SCROLL_SCOPE, usePageScrollMemory } from "../../lib/tabs/usePageScrollMemory";
import { SelectableRow } from "../common/SelectableRow";
import { VideoCard } from "../video/VideoCard";
import { IconButton } from "../ui/IconButton";
import { SearchInput } from "../ui/SearchInput";
import { Select } from "../ui/Select";
import { playlistSortLabel, showsDateAdded, type PlaylistSortOrder } from "../../lib/playlistSort";
import type { SavedItem } from "../../lib/saveToast";
import type { VideoSummary } from "../../types/video";

interface PlaylistSortableListProps {
  videos: VideoSummary[];
  displayVideos: VideoSummary[];
  /** Whether the user can drag rows to reorder this playlist. */
  reorderable?: boolean;
  sortOrder: PlaylistSortOrder;
  sortOptions: PlaylistSortOrder[];
  onSortChange: (order: PlaylistSortOrder) => void;
  /** What the rows are filtered by; a filter hides rows, so dragging waits until it clears. */
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onReorder: (videos: VideoSummary[]) => void;
  onPlay: (video: VideoSummary) => void;
  onAddToQueue?: (video: VideoSummary) => void;
  /** Takes a video out of the playlist from its menu; left out when the playlist isn't yours to change. */
  removeFromPlaylist?: PlaylistRowRemoval;
  /** Shown after the last row, such as the next-page loader. */
  footer?: ReactNode;
  selecting: boolean;
  selectedIds: ReadonlySet<string>;
  onToggleSelected: (videoId: string) => void;
  onStartSelecting: () => void;
  /** Takes the toolbar's place while rows are being picked. */
  selectionBar?: ReactNode;
}

type PlaylistRowRemoval = { label: string; onRemove: (video: VideoSummary, item: SavedItem) => void };

interface SortablePlaylistRowProps {
  video: VideoSummary;
  sortEnabled: boolean;
  onPlay: (video: VideoSummary) => void;
  onAddToQueue?: (video: VideoSummary) => void;
  removeFromPlaylist?: PlaylistRowRemoval;
}

function SortablePlaylistRow({
  video,
  sortEnabled,
  onPlay,
  onAddToQueue,
  removeFromPlaylist,
}: SortablePlaylistRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: video.id,
    disabled: !sortEnabled,
  });

  const style = sortableRowStyle(transform, transition);

  return (
    <div ref={setNodeRef} style={style} className={isDragging ? "opacity-80" : undefined}>
      <VideoCard
        variant="list"
        video={video}
        onPlay={onPlay}
        onAddToQueue={onAddToQueue}
        removeFromPlaylist={removeFromPlaylist}
        showDragHandle={sortEnabled}
        isDragActive={isDragging}
        dragHandleProps={{
          ref: setActivatorNodeRef,
          ...attributes,
          ...listeners,
        }}
      />
    </div>
  );
}

function PlaylistVideoRows({
  displayVideos,
  sortEnabled,
  showAddedDate,
  searchQuery,
  selecting,
  selectedIds,
  onToggleSelected,
  onPlay,
  onAddToQueue,
  removeFromPlaylist,
}: {
  displayVideos: VideoSummary[];
  sortEnabled: boolean;
  showAddedDate: boolean;
  searchQuery: string;
  selecting: boolean;
  selectedIds: ReadonlySet<string>;
  onToggleSelected: (videoId: string) => void;
  onPlay: (video: VideoSummary) => void;
  onAddToQueue?: (video: VideoSummary) => void;
  removeFromPlaylist?: PlaylistRowRemoval;
}) {
  if (displayVideos.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-chrome-neutral-800 py-20 text-center">
        <p className="text-sm font-medium text-chrome-neutral-400">
          {searchQuery.trim()
            ? getString("playlist_search_no_results", searchQuery.trim())
            : getString("playlist_this_playlist_has_no_videos_yet")}
        </p>
      </div>
    );
  }

  if (sortEnabled) {
    return (
      <div className="flex flex-col gap-1.5 sm:gap-2.5">
        {displayVideos.map((video) => (
          <SortablePlaylistRow
            key={video.id}
            video={video}
            sortEnabled={sortEnabled}
            onPlay={onPlay}
            onAddToQueue={onAddToQueue}
            removeFromPlaylist={removeFromPlaylist}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 sm:gap-2.5">
      {displayVideos.map((video) => (
        <SelectableRow
          key={video.id}
          selecting={selecting}
          selected={selectedIds.has(video.id)}
          onToggle={() => onToggleSelected(video.id)}
        >
          <VideoCard
            variant="list"
            video={video}
            onPlay={onPlay}
            onAddToQueue={onAddToQueue}
            removeFromPlaylist={removeFromPlaylist}
            showDragHandle={false}
            showAddedDate={showAddedDate}
          />
        </SelectableRow>
      ))}
    </div>
  );
}

export function PlaylistSortableList({
  videos,
  displayVideos,
  reorderable = true,
  sortOrder,
  sortOptions,
  onSortChange,
  searchQuery,
  onSearchChange,
  onReorder,
  onPlay,
  onAddToQueue,
  removeFromPlaylist,
  footer,
  selecting,
  selectedIds,
  onToggleSelected,
  onStartSelecting,
  selectionBar,
}: PlaylistSortableListProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  usePageScrollMemory(scrollRef, LIST_SCROLL_SCOPE);
  const sortEnabled = reorderable && sortOrder === "manual" && !searchOpen && !selecting;

  const closeSearch = () => {
    setSearchOpen(false);
    onSearchChange("");
  };

  const sensors = useListDragSensors();

  const sortableIds = useMemo(
    () => displayVideos.map((video) => video.id),
    [displayVideos],
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const move = resolveDragMove(event, videos.map((video) => video.id));
    if (!move) return;

    const next = [...videos];
    const [moved] = next.splice(move[0], 1);
    if (!moved) return;
    next.splice(move[1], 0, moved);
    onReorder(next);
  };

  const listBody = (
    <PlaylistVideoRows
      displayVideos={displayVideos}
      sortEnabled={sortEnabled}
      showAddedDate={showsDateAdded(sortOrder)}
      searchQuery={searchQuery}
      selecting={selecting}
      selectedIds={selectedIds}
      onToggleSelected={onToggleSelected}
      onPlay={onPlay}
      onAddToQueue={onAddToQueue}
      removeFromPlaylist={removeFromPlaylist}
    />
  );

  return (
    <section className="flex min-h-0 min-w-0 flex-col lg:h-full">
      <div className="flex shrink-0 items-center gap-2 px-4 pb-2.5 pt-0.5 lg:border-b lg:border-outline-soft lg:bg-background lg:px-0 lg:pb-4 lg:pt-0">
        {selecting ? selectionBar : (
          <>
          <Select
            value={sortOrder}
            onChange={(val) => onSortChange(val as PlaylistSortOrder)}
            options={sortOptions.map((order) => ({ value: order, label: playlistSortLabel(order) }))}
            className="min-w-0 flex-1 max-w-xs"
          />
          {searchOpen ? (
            <>
              <SearchInput
                autoFocus
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") closeSearch();
                }}
                placeholder={getString("playlist_search_in")}
                aria-label={getString("playlist_search_in")}
                containerClassName="min-w-0 flex-1"
              />
              <IconButton aria-label={getString("playlist_search_close")} onClick={closeSearch}>
                <X size={18} />
              </IconButton>
            </>
          ) : (
            <IconButton aria-label={getString("playlist_search_in")} title={getString("playlist_search_in")} onClick={() => setSearchOpen(true)}>
              <Search size={18} />
            </IconButton>
          )}
          <IconButton
            aria-label={getString("playlist_select")}
            title={getString("playlist_select")}
            disabled={displayVideos.length === 0}
            onClick={onStartSelecting}
          >
            <ListChecks size={18} />
          </IconButton>
          </>
        )}
      </div>

      <div ref={scrollRef} className="min-h-0 px-3 pt-1 lg:flex-1 lg:overflow-y-auto lg:px-0 lg:pt-4 lg:pb-app-chrome">
        {sortEnabled ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
              {listBody}
            </SortableContext>
          </DndContext>
        ) : (
          listBody
        )}
        {footer}
      </div>
    </section>
  );
}
