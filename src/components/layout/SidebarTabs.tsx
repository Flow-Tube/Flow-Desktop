import { useState, type ReactNode } from 'react';
import { DndContext, DragOverlay } from '@dnd-kit/core';
import { Plus, Search } from 'lucide-react';
import { useUiStore } from '../../store/useUiStore';
import { useTabsStore } from '../../store/useTabsStore';
import { railRuns, type TabStack } from '../../lib/tabs/tabStacks';
import { useTabSelection } from '../../lib/tabs/useTabSelection';
import { rowKey, useTabDrag, type TabDrag } from '../../lib/tabs/useTabDrag';
import type { DropRow, DropZone } from '../../lib/tabs/tabDrop';
import { getPlural, getString } from '../../lib/i18n/index';
import { growFromPoint } from '../../lib/direction';
import type { MenuAnchor } from '../ui/AnchoredPortalMenu';
import { TabStackHeader } from '../ui/TabStackHeader';
import { tabStackDiscClass, tabStackLineClass } from '../ui/tabStackColor';
import { TabRow } from './tabs/TabRow';
import { TabMenu } from './tabs/TabMenu';
import { StackMenu } from './tabs/StackMenu';
import { EditStackDialog } from './tabs/EditStackDialog';
import { stackLabel } from './tabs/stackLabel';
import { DraggableRow } from './tabs/DraggableRow';
import { TabDragPreview } from './tabs/TabDragPreview';

function isDragged(drag: TabDrag | null, row: DropRow, stackId?: string): boolean {
  if (!drag) return false;
  if (drag.source.kind === 'stack') return row.kind === 'stack' ? row.stackId === drag.source.stackId : stackId === drag.source.stackId;
  return row.kind === 'tab' && drag.source.ids.includes(row.id);
}

function indicatorFor(drag: TabDrag | null, row: DropRow): DropZone | null {
  return drag?.over && rowKey(drag.over) === rowKey(row) ? drag.zone : null;
}

type OpenMenu = { kind: 'tab'; tabId: string; anchor: MenuAnchor } | { kind: 'stack'; stackId: string; anchor: MenuAnchor };

function StackHeaderRow({ stack, count, collapsed, onOpenMenu }: {
  stack: TabStack;
  count: number;
  collapsed: boolean;
  onOpenMenu: (stackId: string, anchor: MenuAnchor) => void;
}) {
  const holdsActive = useTabsStore((s) => s.tabs.some((tab) => tab.id === s.activeId && tab.stackId === stack.id));
  return (
    <TabStackHeader
      label={stackLabel(stack)}
      named={stack.name.length > 0}
      count={count}
      countLabel={getPlural('tabs_stack_count', count)}
      discClass={tabStackDiscClass(stack.color)}
      expanded={!stack.collapsed}
      holdsActive={holdsActive}
      collapsed={collapsed}
      onToggle={() => useTabsStore.getState().setStackCollapsed(stack.id, !stack.collapsed)}
      onOpenMenu={(point) => onOpenMenu(stack.id, { top: point.y, ...growFromPoint(point.x) })}
    />
  );
}

/** Open tabs and tab stacks in the side rail. Hidden while the window has a single tab. */
export function SidebarTabs({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const tabs = useTabsStore((s) => s.tabs);
  const stacks = useTabsStore((s) => s.stacks);
  const selection = useTabSelection();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const editingStack = stacks.find((stack) => stack.id === editing);
  const { drag, moveByKey, context } = useTabDrag(selection, setEditing);

  if (tabs.length < 2) return null;

  const closeMenu = () => setMenu(null);
  const newTab = () => {
    useTabsStore.getState().openTab('/', { activate: true, outsideStack: true });
    onNavigate?.();
  };
  const openTabMenu = (tabId: string, anchor: MenuAnchor) => setMenu({ kind: 'tab', tabId, anchor });
  const openStackMenu = (stackId: string, anchor: MenuAnchor) => setMenu({ kind: 'stack', stackId, anchor });
  const draggable = (row: DropRow, key: string, children: ReactNode, stackId?: string) => (
    <DraggableRow key={key} row={row} dragging={isDragged(drag, row, stackId)} indicator={indicatorFor(drag, row)} onMoveByKey={moveByKey}>
      {children}
    </DraggableRow>
  );
  const row = (tab: (typeof tabs)[number], stack?: TabStack) =>
    draggable(
      { kind: 'tab', id: tab.id },
      tab.id,
      <TabRow
        tab={tab}
        collapsed={collapsed}
        stackLineClass={stack ? tabStackLineClass(stack.color) : undefined}
        selection={selection}
        onNavigate={onNavigate}
        onOpenMenu={openTabMenu}
      />,
      stack?.id,
    );

  return (
    <section aria-label={getString('tabs_section')}>
      <hr className="mx-4 my-3 border-chrome-neutral-800/50" />
      {!collapsed && (
        <div className="flex items-center justify-between py-1 ps-5 pe-3">
          <span className="text-base font-semibold text-chrome-neutral-100">{getString('tabs_section')}</span>
          <div className="flex items-center">
            <button
              type="button"
              aria-label={getString('tabs_search')}
              title={getString('tabs_search')}
              onClick={() => useUiStore.getState().setTabSearchOpen(true)}
              className="grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-low hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label={getString('tabs_new')}
              title={getString('tabs_new')}
              onClick={newTab}
              className="grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-low hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
      <DndContext {...context}>
        <nav className="mt-1 flex flex-col gap-1.5">
          {railRuns(tabs, stacks).map((run) =>
            run.kind === 'tab' ? (
              row(run.tab)
            ) : (
              <div key={run.stack.id} role="group" aria-label={stackLabel(run.stack)} className="flex flex-col gap-1.5">
                {draggable(
                  { kind: 'stack', stackId: run.stack.id },
                  run.stack.id,
                  <StackHeaderRow stack={run.stack} count={run.members.length} collapsed={collapsed} onOpenMenu={openStackMenu} />,
                )}
                {!run.stack.collapsed && run.members.map((tab) => row(tab, run.stack))}
              </div>
            ),
          )}
        </nav>
        <DragOverlay dropAnimation={null}>{drag && <TabDragPreview source={drag.source} />}</DragOverlay>
      </DndContext>
      {menu?.kind === 'tab' && (
        <TabMenu
          tabId={menu.tabId}
          anchor={menu.anchor}
          selection={selection}
          onClose={closeMenu}
          onNewTab={newTab}
          onStackCreated={setEditing}
        />
      )}
      {menu?.kind === 'stack' && <StackMenu stackId={menu.stackId} anchor={menu.anchor} onClose={closeMenu} onEdit={setEditing} />}
      {editingStack && <EditStackDialog stack={editingStack} onClose={() => setEditing(null)} />}
    </section>
  );
}
