import { ListPlus } from "lucide-react";

import type { TitleSummary } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { listItemOf } from "../../../lib/titles/titleLists";
import { useTitleListsStore } from "../../../store/useTitleListsStore";
import { Button } from "../../ui/Button";

/** Opens the add-to-list dialog for the title page's movie or show. */
export function ListsButton({ title }: { title: TitleSummary }) {
  const openAdd = useTitleListsStore((s) => s.openAdd);
  return (
    <Button type="button" variant="tonal" onClick={() => openAdd([listItemOf(title)])} className="focus-visible:ring-2 focus-visible:ring-primary">
      <ListPlus size={16} />
      {getString("titles_lists_button")}
    </Button>
  );
}
