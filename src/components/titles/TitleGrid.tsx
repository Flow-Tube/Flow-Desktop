import { TitlePosterCard, type PosterItem } from "./TitlePosterCard";

interface TitleGridProps {
  items: PosterItem[];
  savedIds: ReadonlySet<string>;
  idOf: (item: PosterItem) => string;
  /** A line in place of each card's year and kind. */
  captionOf?: (item: PosterItem) => string | null;
}

export function TitleGrid({ items, savedIds, idOf, captionOf }: TitleGridProps) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8">
      {items.map((item) => (
        <TitlePosterCard key={idOf(item)} item={item} saved={savedIds.has(idOf(item))} caption={captionOf?.(item) ?? null} />
      ))}
    </div>
  );
}
