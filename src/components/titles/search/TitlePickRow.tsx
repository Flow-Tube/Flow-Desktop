import { Film } from "lucide-react";

import type { TitleSummary } from "../../../lib/api/titles";
import { joinIsolated } from "../../../lib/direction";
import { getString } from "../../../lib/i18n/index";
import { posterAtWidth } from "../../../lib/titles/tmdbImages";
import { useImageFallback } from "../../../lib/useImageFallback";

const SMALL_POSTER_WIDTH = 36;

/** A small poster, or a film icon where there is none. */
export function SmallPoster({ src }: { src: string | null }) {
  const image = useImageFallback([posterAtWidth(src, SMALL_POSTER_WIDTH)]);
  return image.src ? (
    <img src={image.src} alt="" decoding="async" onError={image.onError} className="h-[54px] w-9 shrink-0 rounded-md object-cover" />
  ) : (
    <span className="grid h-[54px] w-9 shrink-0 place-items-center rounded-md bg-surface-container-high text-chrome-neutral-500">
      <Film size={16} />
    </span>
  );
}

interface TitlePickRowProps {
  title: TitleSummary;
  onPick: () => void;
  /** Marks the row picked, for a list where one can be chosen. */
  picked?: boolean;
}

/** One title to pick: poster, name, year and kind. */
export function TitlePickRow({ title, onPick, picked }: TitlePickRowProps) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        picked ? "bg-surface-container-highest" : "hover:bg-surface-row-hover"
      }`}
      onClick={onPick}
    >
      <SmallPoster src={title.poster} />
      <span className="min-w-0">
        <span dir="auto" className="block truncate font-medium text-chrome-neutral-100">{title.title}</span>
        <span className="text-xs text-chrome-neutral-400">
          {joinIsolated([title.year ? String(title.year) : null, getString(title.kind === "movie" ? "titles_kind_movie" : "titles_kind_tv")])}
        </span>
      </span>
    </button>
  );
}
