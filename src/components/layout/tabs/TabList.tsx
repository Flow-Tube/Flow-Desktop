import { useState, type ReactNode } from 'react';
import { DndContext, DragOverlay } from '@dnd-kit/core';
import { useTabsStore } from '../../../store/useTabsStore';
import { railRuns, type TabStack } from '../../../lib/tabs/tabStacks';
import { useTabSelection } from '../../../lib/tabs/useTabSelection';
import { rowKey, useTabDrag, type TabDrag } from '../../../lib/tabs/useTabDrag';
import type { DropRow, DropZone } from '../../../lib/tabs/tabDrop';
import type { TabLayout } from '../../../lib/tabs/tabLayout';
import { getPlural } from '../../../lib/i18n/index';
import { growFromPoint } from '../../../lib/direction';
import type { MenuAnchor } from '../../ui/AnchoredPortalMenu';
import { ChipRow } from '../../ui/ChipRow';
import { TabBarStack } from '../../ui/TabBarStack';
import { TabStackHeader } from '../../ui/TabStackHeader';
import { tabStackDiscClass, tabStackLineClass } from '../../ui/tabStackColor';
import { TabRow } from './TabRow';
import { TabMenu } from './TabMenu';
import { StackMenu } from './StackMenu';
import { EditStackDialog } from './EditStackDialog';
import { stackLabel } from './stackLabel';
import { DraggableRow } from './DraggableRow';
import { TabDragPreview } from './TabDragPreview';

function isDragged(drag: TabDrag | null, row: DropRow, stackId?: string): boolean {
  if (!drag) return false;
  if (drag.source.kind === 'stack') return row.kind === 'stack' ? row.stackId === drag.source.stackId : stackId === drag.source.stackId;
  return row.kind === 'tab' && drag.source.ids.includes(row.id);
}

function indicatorFor(drag: TabDrag | null, row: DropRow): DropZone | null {
  return drag?.over && rowKey(drag.over) === rowKey(row) ? drag.zone : null;
}

type OpenMenu = { kind: 'tab'; tabId: string; anchor: MenuAnchor } | { kind: 'stack'; stackId: string; anchor: MenuAnchor };

function StackHeaderRow({ stack, count, layout, collapsed, onOpenMenu }: {
  stack: TabStack;
  count: number;
  layout: TabLayout;
  collapsed: boolean;
  onOpenMenu: (stackId: string, anchor: MenuAnchor) => void;
}) {
  const holdsActive = useTabsStore((s) => s.tabs.some((tab) => tab.id === s.activeId && tab.stackId === stack.id));
  const item = {
    label: stackLabel(stack),
    named: stack.name.length > 0,
    count,
    countLabel: getPlural('tabs_stack_count', count),
    discClass: tabStackDiscClass(stack.color),
    expanded: !stack.collapsed,
    holdsActive,
    onToggle: () => useTabsStore.getState().setStackCollapsed(stack.id, !stack.collapsed),
    onOpenMenu: (point: { x: number; y: number }) => onOpenMenu(stack.id, { top: point.y, ...growFromPoint(point.x) }),
  };
  return layout === 'horizontal' ? <TabBarStack {...item} /> : <TabStackHeader {...item} collapsed={collapsed} />;
}

interface TabListProps {
  layout: TabLayout;
  /** The rail shows icons only. */
  collapsed?: boolean;
  onNewTab: () => void;
  onNavigate?: () => void;
}

/** The open tabs and tab stacks with their menus and dragging, down the side rail or along the bar. */
export function TabList({ layout, collapsed = false, onNewTab, onNavigate }: TabListProps) {
  const tabs = useTabsStore((s) => s.tabs);
  const stacks = useTabsStore((s) => s.stacks);
  const selection = useTabSelection();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const editingStack = stacks.find((stack) => stack.id === editing);
  const { drag, moveByKey, context } = useTabDrag(layout, selection, setEditing);
  const horizontal = layout === 'horizontal';

  const closeMenu = () => setMenu(null);
  const openTabMenu = (tabId: string, anchor: MenuAnchor) => setMenu({ kind: 'tab', tabId, anchor });
  const openStackMenu = (stackId: string, anchor: MenuAnchor) => setMenu({ kind: 'stack', stackId, anchor });
  const draggable = (row: DropRow, key: string, children: ReactNode, stackId?: string) => (
    <DraggableRow
      key={key}
      row={row}
      layout={layout}
      dragging={isDragged(drag, row, stackId)}
      indicator={indicatorFor(drag, row)}
      onMoveByKey={moveByKey}
    >
      {children}
    </DraggableRow>
  );
  const row = (tab: (typeof tabs)[number], stack?: TabStack) =>
    draggable(
      { kind: 'tab', id: tab.id },
      tab.id,
      <TabRow
        tab={tab}
        layout={layout}
        collapsed={collapsed}
        stackLineClass={stack ? tabStackLineClass(stack.color) : undefined}
        selection={selection}
        onNavigate={onNavigate}
        onOpenMenu={openTabMenu}
      />,
      stack?.id,
    );

  const items = railRuns(tabs, stacks).map((run) =>
    run.kind === 'tab' ? (
      row(run.tab)
    ) : (
      <div key={run.stack.id} role="group" aria-label={stackLabel(run.stack)} className={horizontal ? 'contents' : 'flex flex-col gap-1.5'}>
        {draggable(
          { kind: 'stack', stackId: run.stack.id },
          run.stack.id,
          <StackHeaderRow stack={run.stack} count={run.members.length} layout={layout} collapsed={collapsed} onOpenMenu={openStackMenu} />,
        )}
        {!run.stack.collapsed && run.members.map((tab) => row(tab, run.stack))}
      </div>
    ),
  );

  return (
    <>
      <DndContext {...context}>
        {horizontal ? (
          <nav className="flex min-w-0 flex-1">
            <ChipRow className="gap-1.5" wheelScrolls>{items}</ChipRow>
          </nav>
        ) : (
          <nav className="mt-1 flex flex-col gap-1.5">{items}</nav>
        )}
        <DragOverlay dropAnimation={null}>{drag && <TabDragPreview source={drag.source} layout={layout} />}</DragOverlay>
      </DndContext>
      {menu?.kind === 'tab' && (
        <TabMenu
          tabId={menu.tabId}
          anchor={menu.anchor}
          selection={selection}
          onClose={closeMenu}
          onNewTab={onNewTab}
          onStackCreated={setEditing}
        />
      )}
      {menu?.kind === 'stack' && <StackMenu stackId={menu.stackId} anchor={menu.anchor} onClose={closeMenu} onEdit={setEditing} />}
      {editingStack && <EditStackDialog stack={editingStack} onClose={() => setEditing(null)} />}
    </>
  );
}
