import { SelectableRow } from "../common/SelectableRow";
import type { MediaMenuAction } from "../ui/MediaMenu";
import { TitlePosterCard, type PosterItem } from "./TitlePosterCard";

interface TitleGridProps {
  items: PosterItem[];
  savedIds: ReadonlySet<string>;
  idOf: (item: PosterItem) => string;
  /** A line in place of each card's year and kind. */
  captionOf?: (item: PosterItem) => string | null;
  /** While set, a click picks a card instead of opening it. */
  selection?: { selected: ReadonlySet<string>; onToggle: (id: string) => void } | null;
  /** Actions the page adds to each card's menu. */
  actionsOf?: (item: PosterItem) => MediaMenuAction[];
}

export const TITLE_GRID = "grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8";

export function TitleGrid({ items, savedIds, idOf, captionOf, selection, actionsOf }: TitleGridProps) {
  return (
    <div className={TITLE_GRID}>
      {items.map((item) => {
        const id = idOf(item);
        const card = <TitlePosterCard item={item} saved={savedIds.has(id)} caption={captionOf?.(item) ?? null} extraActions={actionsOf?.(item)} />;
        return selection ? (
          <SelectableRow key={id} card selecting selected={selection.selected.has(id)} onToggle={() => selection.onToggle(id)}>
            {card}
          </SelectableRow>
        ) : (
          <div key={id} className="min-w-0">
            {card}
          </div>
        );
      })}
    </div>
  );
}
