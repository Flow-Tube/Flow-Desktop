import { useTabsStore } from '../../../store/useTabsStore';
import { currentEntry, type TabHistory } from '../../../lib/tabs/tabHistory';
import { tabIconFor } from '../../../lib/tabs/tabPage';
import type { DragSource } from '../../../lib/tabs/tabDrop';
import type { TabLayout } from '../../../lib/tabs/tabLayout';
import { tabStackDiscClass } from '../../ui/tabStackColor';
import { TabIconView, useTabLabel } from './TabRow';
import { stackLabel } from './stackLabel';

const PILL = 'flex h-full items-center rounded-full border border-outline-soft bg-surface-container-high text-sm font-medium text-chrome-neutral-100';

/** The icon's column, as wide as in the rail or as tight as in the bar. */
const ICON: Record<TabLayout, string> = { vertical: 'w-14', horizontal: 'ps-2.5 pe-2 *:h-5 *:w-5' };

function TabPreview({ tab, extra, layout }: { tab: TabHistory; extra: number; layout: TabLayout }) {
  const label = useTabLabel(tab);
  return (
    <div className={PILL}>
      <span className={`grid shrink-0 place-items-center ${ICON[layout]}`}>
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

/** What follows the pointer while tabs or a stack are dragged. */
export function TabDragPreview({ source, layout }: { source: DragSource; layout: TabLayout }) {
  const tabs = useTabsStore((s) => s.tabs);
  const stack = useTabsStore((s) => (source.kind === 'stack' ? s.stacks.find((entry) => entry.id === source.stackId) : undefined));
  if (source.kind === 'stack') {
    if (!stack) return null;
    const count = tabs.filter((tab) => tab.stackId === stack.id).length;
    return (
      <div className={PILL}>
        <span className={`grid shrink-0 place-items-center ${layout === 'horizontal' ? 'px-1.5' : 'w-14'}`}>
          <span className={`grid place-items-center rounded-full text-xs font-semibold tabular-nums ${layout === 'horizontal' ? 'h-5 min-w-5 px-1' : 'h-6 min-w-6 px-1.5'} ${tabStackDiscClass(stack.color)}`}>
            {count}
          </span>
        </span>
        <span dir="auto" className="sidebar-label min-w-0 flex-1 truncate font-semibold">{stackLabel(stack)}</span>
      </div>
    );
  }
  const first = tabs.find((tab) => tab.id === source.ids[0]);
  return first ? <TabPreview tab={first} extra={source.ids.length - 1} layout={layout} /> : null;
}
