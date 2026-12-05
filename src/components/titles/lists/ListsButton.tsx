import { ListPlus } from "lucide-react";

import type { TitleSummary } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { listItemOf } from "../../../lib/titles/titleLists";
import { useInAnyList } from "../../../lib/titles/useInAnyList";
import { useTitleListsStore } from "../../../store/useTitleListsStore";
import { Button } from "../../ui/Button";
import { ICON_ACTION } from "../TitleActions";

/** Opens the add-to-list dialog for the title page's movie or show; gold once it's in a list. */
export function ListsButton({ title }: { title: TitleSummary }) {
  const openAdd = useTitleListsStore((s) => s.openAdd);
  const inAny = useInAnyList(title.id);
  const label = getString("titles_lists_button");
  return (
    <Button type="button" variant="tonal" aria-label={label} title={label} onClick={() => openAdd([listItemOf(title)])} className={ICON_ACTION}>
      <ListPlus size={18} className={inAny ? "text-primary" : undefined} />
    </Button>
  );
}
