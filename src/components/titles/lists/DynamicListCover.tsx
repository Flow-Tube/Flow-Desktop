import type { ListRules, TitleList } from "../../../lib/api/titleLists";
import { useDynamicList } from "../../../lib/titles/useDynamicList";
import { ListCover } from "./AddToListDialog";

/** A dynamic list holds no titles, so its cover is the first poster its rules find now. */
export function DynamicListCover({ list }: { list: TitleList & { rules: ListRules } }) {
  const { items } = useDynamicList(list.rules);
  const covers = (items ?? []).flatMap((item) => (item.poster ? [item.poster] : [])).slice(0, 1);
  return <ListCover list={{ name: list.name, covers }} className="h-16 w-11" />;
}
