import { useTabsStore } from '../../../store/useTabsStore';
import { currentEntry, type TabHistory } from '../../../lib/tabs/tabHistory';
import { tabIconFor } from '../../../lib/tabs/tabPage';
import type { DragSource } from '../../../lib/tabs/tabDrop';
import { tabStackDiscClass } from '../../ui/tabStackColor';
import { TabIconView, useTabLabel } from './TabRow';
import { stackLabel } from './stackLabel';

const PILL = 'flex h-10 items-center rounded-full border border-outline-soft bg-surface-container-high text-sm font-medium text-chrome-neutral-100';

function TabPreview({ tab, extra }: { tab: TabHistory; extra: number }) {
  const label = useTabLabel(tab);
  return (
    <div className={PILL}>
      <span className="grid w-14 shrink-0 place-items-center">
        <TabIconView icon={tabIconFor(currentEntry(tab).pathname)} />
      </span>
      <span dir="auto" className="sidebar-label min-w-0 flex-1 truncate">{label}</span>
      {extra > 0 && (
        <span className="sidebar-label me-3 grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold tabular-nums text-on-primary">
          +{extra}
        </span>
      )}
    </div>
  );
}

/** What follows the pointer while tabs or a stack are dragged in the rail. */
export function TabDragPreview({ source }: { source: DragSource }) {
  const tabs = useTabsStore((s) => s.tabs);
  const stack = useTabsStore((s) => (source.kind === 'stack' ? s.stacks.find((entry) => entry.id === source.stackId) : undefined));
  if (source.kind === 'stack') {
    if (!stack) return null;
    const count = tabs.filter((tab) => tab.stackId === stack.id).length;
    return (
      <div className={PILL}>
        <span className="grid w-14 shrink-0 place-items-center">
          <span className={`grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums ${tabStackDiscClass(stack.color)}`}>
            {count}
          </span>
        </span>
        <span dir="auto" className="sidebar-label min-w-0 flex-1 truncate font-semibold">{stackLabel(stack)}</span>
      </div>
    );
  }
  const first = tabs.find((tab) => tab.id === source.ids[0]);
  return first ? <TabPreview tab={first} extra={source.ids.length - 1} /> : null;
}
