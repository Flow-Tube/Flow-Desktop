import { useRef, type ReactNode } from "react";

import { useNearViewport } from "../../lib/nearViewport";
import { useHideWatchedRows } from "../../lib/titles/hiddenTitles";
import { ShelfScroller } from "../ui/ShelfScroller";
import { TitlePosterCard, type PosterItem } from "./TitlePosterCard";

interface TitleShelfProps {
  title: string;
  items: PosterItem[];
  savedIds: ReadonlySet<string>;
  idOf: (item: PosterItem) => string;
  action?: ReactNode;
  /**
   * Mount the cards only once the shelf scrolls near. A page of sixty shelves would otherwise
   * build and decode over a thousand posters up front.
   */
  lazy?: boolean;
  /** A browsing row, which leaves out finished titles while Hide watched is on. */
  browsing?: boolean;
}

/** The middle of a poster: the shelf's top padding plus half of a 2:3 poster 140 or 160 wide. */
const POSTER_MIDDLE = "top-[117px] sm:top-[132px]";

export function TitleShelf({ title, items: all, savedIds, idOf, action, lazy = false, browsing = false }: TitleShelfProps) {
  const ref = useRef<HTMLElement>(null);
  const near = useNearViewport(ref, lazy);
  const { filter } = useHideWatchedRows();
  const items = browsing ? filter(all) : all;
  if (items.length === 0) return null;
  const shown = !lazy || near;
  return (
    <section ref={ref} className="title-shelf flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 dir="auto" className="text-lg font-bold tracking-tight text-chrome-neutral-100">{title}</h2>
        {action}
      </div>
      {shown ? (
        <ShelfScroller navTopClassName={POSTER_MIDDLE} className="hide-scrollbar -mx-3 -mt-2 flex snap-x scroll-px-3 gap-4 px-3 pb-3 pt-3">
          {items.map((item) => (
            <div key={idOf(item)} className="w-[140px] shrink-0 snap-start sm:w-[160px]">
              <TitlePosterCard item={item} saved={savedIds.has(idOf(item))} />
            </div>
          ))}
        </ShelfScroller>
      ) : (
        <div className="title-shelf-placeholder" aria-hidden="true" />
      )}
    </section>
  );
}
