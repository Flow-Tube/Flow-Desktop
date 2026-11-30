import { useRef, type ReactNode } from "react";

import { useNearViewport } from "../../lib/nearViewport";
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
}

export function TitleShelf({ title, items, savedIds, idOf, action, lazy = false }: TitleShelfProps) {
  const ref = useRef<HTMLElement>(null);
  const near = useNearViewport(ref, lazy);
  if (items.length === 0) return null;
  const shown = !lazy || near;
  return (
    <section ref={ref} className="title-shelf flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 dir="auto" className="text-lg font-bold tracking-tight text-chrome-neutral-100">{title}</h2>
        {action}
      </div>
      {shown ? (
        <ShelfScroller className="hide-scrollbar flex snap-x gap-4 px-3 -mx-3 pb-2 scroll-px-3">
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
