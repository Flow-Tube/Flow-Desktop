import { AppWindow, CheckSquare, Copy, CopyX, Layers, LayersPlus, Plus, Search, Square, SquareMinus, X, XCircle } from 'lucide-react';
import { useUiStore } from '../../../store/useUiStore';
import { useTabsStore } from '../../../store/useTabsStore';
import { AnchoredPortalMenu, type MenuAnchor } from '../../ui/AnchoredPortalMenu';
import { getPlural, getString } from '../../../lib/i18n/index';
import { moveTabToNewWindow } from '../../../lib/openTarget';
import { closeDuplicateTabsWithUndo } from '../../../lib/tabs/closeDuplicateTabs';
import { duplicateTabGroups } from '../../../lib/tabs/tabDuplicates';
import { closeOtherTabs, closeTabWithPlayback } from '../../../lib/tabs/tabPlayback';
import { menuTargets } from '../../../lib/tabs/tabSelection';
import type { TabSelectionControls } from '../../../lib/tabs/useTabSelection';
import { stackLabel } from './stackLabel';
import { TAB_MENU_CLASS, TabMenuRow, TabMenuSeparator } from './TabMenuRow';

interface TabMenuProps {
  tabId: string;
  anchor: MenuAnchor;
  selection: TabSelectionControls;
  onClose: () => void;
  onNewTab: () => void;
  /** A new stack was made; its name is asked for next. */
  onStackCreated: (stackId: string) => void;
}

/** Right-click on a tab. With several tabs picked and this one among them, it acts on all of them. */
export function TabMenu({ tabId, anchor, selection, onClose, onNewTab, onStackCreated }: TabMenuProps) {
  const tabs = useTabsStore((s) => s.tabs);
  const stacks = useTabsStore((s) => s.stacks);
  const order = tabs.map((tab) => tab.id);
  const targets = menuTargets(selection.selection, tabId, order);
  const many = targets.length > 1;
  const chosen = tabs.filter((tab) => targets.includes(tab.id));
  const picked = selection.selection.ids.has(tabId);
  const joinable = stacks.filter((stack) => chosen.some((tab) => tab.stackId !== stack.id));
  const anyStacked = chosen.some((tab) => tab.stackId);

  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  const store = useTabsStore.getState;

  return (
    <AnchoredPortalMenu anchor={anchor} onClose={onClose} className={TAB_MENU_CLASS}>
      <TabMenuRow icon={<Plus size={16} />} label={getString('tabs_new')} onSelect={run(onNewTab)} />
      <TabMenuRow icon={<Search size={16} />} label={getString('tabs_search')} onSelect={run(() => useUiStore.getState().setTabSearchOpen(true))} />
      {!many && (
        <>
          <TabMenuRow icon={<Copy size={16} />} label={getString('tabs_duplicate')} onSelect={run(() => store().duplicateTab(tabId))} />
          <TabMenuRow icon={<AppWindow size={16} />} label={getString('move_to_new_window')} onSelect={run(() => void moveTabToNewWindow(tabId))} />
        </>
      )}
      <TabMenuSeparator />
      {many ? (
        <TabMenuRow
          icon={<Layers size={16} />}
          label={getPlural('tabs_stack_selected', targets.length)}
          onSelect={run(() => {
            const made = store().createStack(targets);
            selection.clear();
            if (made) onStackCreated(made);
          })}
        />
      ) : null}
      <TabMenuRow
        icon={picked ? <SquareMinus size={16} /> : <CheckSquare size={16} />}
        label={getString(picked ? 'tabs_deselect' : 'tabs_select')}
        onSelect={run(() => selection.toggle(tabId))}
      />
      {joinable.map((stack) => (
        <TabMenuRow
          key={stack.id}
          icon={<LayersPlus size={16} />}
          label={getString('tabs_add_to_stack', stackLabel(stack))}
          onSelect={run(() => {
            store().addTabsToStack(targets, stack.id);
            selection.clear();
          })}
        />
      ))}
      {anyStacked && (
        <TabMenuRow
          icon={<Square size={16} />}
          label={getString('tabs_remove_from_stack')}
          onSelect={run(() => {
            store().removeTabsFromStack(targets);
            selection.clear();
          })}
        />
      )}
      <TabMenuSeparator />
      {duplicateTabGroups(tabs).length > 0 && (
        <TabMenuRow icon={<CopyX size={16} />} label={getString('tabs_close_duplicates')} onSelect={run(closeDuplicateTabsWithUndo)} />
      )}
      {!many && <TabMenuRow icon={<XCircle size={16} />} label={getString('tabs_close_others')} onSelect={run(() => closeOtherTabs(tabId))} />}
      <TabMenuRow
        icon={<X size={16} />}
        label={many ? getPlural('tabs_close_selected', targets.length) : getString('tabs_close')}
        onSelect={run(() => {
          for (const id of targets) closeTabWithPlayback(id);
          selection.clear();
        })}
      />
    </AnchoredPortalMenu>
  );
}
