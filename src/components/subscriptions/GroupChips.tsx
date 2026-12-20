import { useMemo, type ReactNode } from "react";
import { Pencil } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { subgroupChips, UNGROUPED_GROUP_KEY } from "../../lib/subscriptionGroupSelection";
import { groupTree } from "../../lib/subscriptionGroupTree";
import type { SubscriptionGroup } from "../../store/useSubscriptionStore";
import { CategoryChips } from "../layout/CategoryChips";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";

interface GroupChipsProps {
  groups: SubscriptionGroup[];
  /** The picked group, the Ungrouped key, or null for All. */
  selected: string | null;
  showUngrouped: boolean;
  onSelect: (name: string | null) => void;
  onManage: () => void;
  leading: ReactNode;
}

/** The top-level groups, then a line for each picked group that holds others. */
export function GroupChips({ groups, selected, showUngrouped, onSelect, onManage, leading }: GroupChipsProps) {
  const rows = useMemo(() => groupTree(groups), [groups]);
  const { top, levels } = useMemo(() => subgroupChips(rows, selected), [rows, selected]);
  const all = getString("subscriptions_group_all");

  return (
    <div className="border-y border-outline-soft">
      <div className="flex items-center gap-3">
        <CategoryChips
          leading={leading}
          categories={[all, ...rows.filter((row) => row.parent === null).map((row) => row.group.name)]}
          activeCategory={selected ? top ?? "" : all}
          onCategoryChange={(label) => onSelect(label === all ? null : label)}
          trailing={
            showUngrouped ? (
              <Chip active={selected === UNGROUPED_GROUP_KEY} onClick={() => onSelect(UNGROUPED_GROUP_KEY)}>
                {getString("subscriptions_group_ungrouped")}
              </Chip>
            ) : null
          }
          sticky={false}
          className="min-w-0 flex-1"
        />
        <Button variant="ghost" size="sm" className="me-1 shrink-0" onClick={onManage}>
          <Pencil size={15} />
          {getString("subscriptions_groups_manage")}
        </Button>
      </div>
      {levels.map(({ parent, names, active }) => (
        <CategoryChips
          key={parent}
          leading={
            <Chip active={active === null} onClick={() => onSelect(parent)}>
              {getString("subscriptions_group_all_of", parent)}
            </Chip>
          }
          categories={names}
          activeCategory={active ?? ""}
          onCategoryChange={onSelect}
          sticky={false}
          className="border-t border-outline-soft"
        />
      ))}
    </div>
  );
}
