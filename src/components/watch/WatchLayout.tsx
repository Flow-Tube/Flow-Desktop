import { useRef } from "react";
import { usePlayerStore } from "../../store/usePlayerStore";
import { usePageEnterMotion } from "../../lib/usePageEnterMotion";
import { useWatchMetaHeight } from "../../lib/useWatchMetaHeight";
import type { WatchLayoutProps } from "./types";

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/*
  One tree for both layouts, with only classes changing: switching to theater mode
  used to swap trees, which remounted comments, live chat and the side panels and
  made them load again. The second row is `1fr` so a tall sidebar spanning both rows
  never opens a gap under the player.

  The sidebar only scrolls from `lg` up, and that is also the only place it
  clips: related cards bleed past their own box so their colour wash can grow.
  `lg:p-2` keeps that bleed inside the scroller's paint box. With tabs, the sidebar is a fixed
  height and the tab content scrolls inside it, keeping the tab bar in view; the tabs carry the
  padding themselves.

  The page is only as tall as its columns: the pane around it is shorter than the window, so a
  full-window minimum left empty space to scroll under the tabs (#867). With tabs outside theater
  mode, `watch-fit` sizes the player to the room the block under it leaves, so the page fits.

  z-[31] puts both columns above the player's glow layer (z-30), so the glow passes behind them,
  and under the picture (z-32), so text scrolling up never draws over the video while the frame
  catches up with the page (#1048). All three stay below the top bar's z-40, whose search
  suggestions hang down over this page.
*/
export function WatchLayout({ player, metadata, description, comments, sidebar, tabs = false }: WatchLayoutProps) {
  const isTheaterMode = usePlayerStore((s) => s.isTheaterMode);
  const videoId = usePlayerStore((s) => s.currentVideo?.id);
  const fit = tabs && !isTheaterMode;
  const gridRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  // The player glides to its new box; what moved under it fades in at its new place.
  const layoutKey = isTheaterMode ? "theater" : "default";
  usePageEnterMotion(mainRef, layoutKey, false);
  usePageEnterMotion(sideRef, layoutKey, false);
  useWatchMetaHeight(mainRef, gridRef, fit, videoId);

  return (
    <div className="bg-background text-chrome-neutral-100">
      <div
        ref={gridRef}
        className={cx(
          "mx-auto grid w-full grid-cols-1 items-start gap-x-6 gap-y-5 lg:grid-rows-[auto_1fr]",
          isTheaterMode
            ? "max-w-full px-0 pt-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1100px)_400px_minmax(0,1fr)]"
            : cx(fit ? "lg:watch-fit" : "max-w-watch", "px-4 pt-4 md:px-6 md:pt-6 lg:grid-cols-[1fr_400px]"),
        )}
      >
        <div
          className={cx(
            "w-full min-w-0 lg:row-start-1",
            isTheaterMode ? "z-10 bg-chrome-black lg:col-span-full" : "lg:col-start-1",
          )}
        >
          {player}
        </div>

        <div
          ref={mainRef}
          className={cx(
            "relative z-[31] flex w-full min-w-0 flex-col gap-5 lg:row-start-2",
            isTheaterMode ? "lg:col-start-2" : "lg:col-start-1",
          )}
        >
          {metadata}
          {description}
          {comments}
        </div>

        <div
          ref={sideRef}
          className={cx(
            "relative z-[31] flex w-full min-h-0 flex-col gap-5 overscroll-contain lg:sticky lg:top-6 lg:self-start",
            tabs
              ? "lg:h-watch-side lg:overflow-hidden"
              : "lg:max-h-watch-side lg:overflow-y-auto lg:p-2",
            isTheaterMode ? "lg:col-start-3 lg:row-start-2" : "lg:col-start-2 lg:row-span-2 lg:row-start-1",
          )}
        >
          {sidebar}
        </div>
      </div>
    </div>
  );
}
