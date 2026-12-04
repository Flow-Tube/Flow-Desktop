import { ChevronDown, ChevronRight, Pencil, Plus, Ungroup, X } from 'lucide-react';
import { useTabsStore } from '../../../store/useTabsStore';
import { useConfirmStore } from '../../../store/useConfirmStore';
import { AnchoredPortalMenu, type MenuAnchor } from '../../ui/AnchoredPortalMenu';
import { getPlural, getString } from '../../../lib/i18n/index';
import { closeStack, switchToTab } from '../../../lib/tabs/tabPlayback';
import { stackLabel } from './stackLabel';
import { TAB_MENU_CLASS, TabMenuRow, TabMenuSeparator } from './TabMenuRow';

interface StackMenuProps {
  stackId: string;
  anchor: MenuAnchor;
  onClose: () => void;
  onEdit: (stackId: string) => void;
}

/** Asks first, since a stack is at least two tabs. */
export async function confirmCloseStack(stackId: string): Promise<void> {
  const { stacks, tabs } = useTabsStore.getState();
  const stack = stacks.find((candidate) => candidate.id === stackId);
  if (!stack) return;
  const count = tabs.filter((tab) => tab.stackId === stackId).length;
  const confirmed = await useConfirmStore.getState().ask({
    title: getString('tabs_stack_close_title'),
    message: getPlural('tabs_stack_close_message', count, stackLabel(stack)),
    confirmLabel: getString('tabs_stack_close_confirm'),
    destructive: true,
  });
  if (confirmed) closeStack(stackId);
}

/** Right-click on a stack's row. */
export function StackMenu({ stackId, anchor, onClose, onEdit }: StackMenuProps) {
  const stack = useTabsStore((s) => s.stacks.find((candidate) => candidate.id === stackId));
  if (!stack) return null;
  const store = useTabsStore.getState;
  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  const newTabInStack = () => {
    const id = store().openTab('/', { outsideStack: true });
    store().addTabsToStack([id], stackId);
    switchToTab(id);
  };

  return (
    <AnchoredPortalMenu anchor={anchor} onClose={onClose} className={TAB_MENU_CLASS}>
      <TabMenuRow icon={<Pencil size={16} />} label={getString('tabs_stack_edit')} onSelect={run(() => onEdit(stackId))} />
      <TabMenuRow icon={<Plus size={16} />} label={getString('tabs_stack_new_tab')} onSelect={run(newTabInStack)} />
      <TabMenuRow
        icon={stack.collapsed ? <ChevronDown size={16} /> : <ChevronRight size={16} className="rtl:-scale-x-100" />}
        label={getString(stack.collapsed ? 'tabs_stack_expand' : 'tabs_stack_collapse')}
        onSelect={run(() => store().setStackCollapsed(stackId, !stack.collapsed))}
      />
      <TabMenuRow icon={<Ungroup size={16} />} label={getString('tabs_stack_ungroup')} onSelect={run(() => store().ungroupStack(stackId))} />
      <TabMenuSeparator />
      <TabMenuRow icon={<X size={16} />} label={getString('tabs_stack_close')} onSelect={run(() => void confirmCloseStack(stackId))} />
    </AnchoredPortalMenu>
  );
}
