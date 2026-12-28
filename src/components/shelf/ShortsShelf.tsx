import React from "react";
import { ShelfScroller } from "../ui/ShelfScroller";
import type { ShortVideoSummary, VideoSummary } from "../../types/video";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { SETTINGS } from "../../lib/settings/schema";
import { useShortsEnabled } from "../../lib/useShortsContent";
import { ShortCard } from "../shorts/ShortCard";
import { useShelfWindow } from "../../lib/useShelfWindow";

interface ShortsShelfProps {
  title: string;
  /** Shown at the end of the header, such as a "See all" button. */
  action?: React.ReactNode;
  shorts: ShortVideoSummary[];
  onPlay: (video: VideoSummary) => void;
  /** Render even while Shorts are globally banned (e.g. for an explicitly whitelisted channel). */
  allowWhenDisabled?: boolean;
}

export const ShortsShelf: React.FC<ShortsShelfProps> = ({
  title,
  action,
  shorts,
  allowWhenDisabled = false,
}) => {
  const shortsShelfEnabled = useAppSettingsStore((state) => state.values[SETTINGS.SHORTS_SHELF_ENABLED] !== "false");
  const shortsEnabled = useShortsEnabled();
  const { count, onNearEnd } = useShelfWindow(shorts?.length ?? 0);
  if ((!shortsShelfEnabled && !allowWhenDisabled) || (!shortsEnabled && !allowWhenDisabled) || !shorts?.length) return null;

  return (
    <div className="relative flex flex-col gap-4 py-4 border-b border-chrome-zinc-900 last:border-0">
      {/* Shelf Header */}
      <div className="flex items-center justify-between">
        <h2 dir="auto" className="text-lg font-bold tracking-tight text-chrome-zinc-100">{title}</h2>
        {action}
      </div>

      <ShelfScroller className="flex gap-4 px-3 -mx-3 pt-3 -mt-2 pb-3" onNearEnd={onNearEnd}>
        {/* Only the cards are windowed: the player still gets every Short as its queue. */}
        {shorts.slice(0, count).map((short) => (
          <ShortCard
            key={short.id}
            short={short}
            queue={shorts}
            variant="shelf"
          />
        ))}
      </ShelfScroller>
    </div>
  );
};
