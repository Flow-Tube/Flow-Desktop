import { getString } from "../../../lib/i18n/index";
import { useCollection } from "../../../lib/titles/useTitles";
import { posterId } from "../TitlePosterCard";
import { TitleShelf } from "../TitleShelf";

/** The franchise a movie belongs to, in release order; hidden when it can't load. */
export function CollectionRow({ id, collection, savedIds }: { id?: string; collection: { id: number; name: string }; savedIds: ReadonlySet<string> }) {
  const parts = useCollection(collection.id);
  const items = parts.data?.parts ?? [];
  if (items.length < 2) return null;
  return (
    <div id={id} className="scroll-mt-28">
      <TitleShelf title={getString("titles_collection_part", parts.data?.name || collection.name)} items={items} savedIds={savedIds} idOf={posterId} />
    </div>
  );
}
