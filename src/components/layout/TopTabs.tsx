import { useEffect, useLayoutEffect, useRef } from 'react';
import { useTabsStore } from '../../store/useTabsStore';
import { useTopChromeSeeThrough } from '../../lib/useTopChromeSeeThrough';
import { snapshotActiveTab } from '../../lib/tabs/useTabSnapshots';
import { rowKey } from '../../lib/tabs/useTabDrag';
import { getString } from '../../lib/i18n/index';
import { TabHoverPreview } from './tabs/TabHoverPreview';
import { TabList } from './tabs/TabList';
import { TabListActions } from './tabs/TabListActions';

/** Read by every height measured from the window's top; 0 while there is no bar. */
const HEIGHT_VAR = '--app-tabbar-height';

const newTab = () => {
  useTabsStore.getState().openTab('/', { activate: true, outsideStack: true });
};

/** Open tabs in one row under the top bar (#1189). Drawn only while there are several. */
export function TopTabs() {
  const ref = useRef<HTMLElement>(null);
  const activeId = useTabsStore((s) => s.activeId);
  const seeThrough = useTopChromeSeeThrough();

  useLayoutEffect(() => {
    document.documentElement.style.setProperty(HEIGHT_VAR, '2.5rem');
    return () => {
      document.documentElement.style.removeProperty(HEIGHT_VAR);
    };
  }, []);

  useEffect(() => {
    const row = ref.current?.querySelector(`[data-tab-row="${CSS.escape(rowKey({ kind: 'tab', id: activeId }))}"]`);
    row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  return (
    <section
      ref={ref}
      aria-label={getString('tabs_section')}
      // On the way to another tab: the page as it is now, scrolled and all.
      onPointerEnter={() => void snapshotActiveTab()}
      className={`relative z-40 flex h-10 shrink-0 items-center gap-2 px-3 ${
        seeThrough ? 'bg-transparent transition-colors duration-200 ease-out' : 'bg-background'
      }`}
    >
      <TabList layout="horizontal" onNewTab={newTab} />
      <TabListActions onNewTab={newTab} />
      <TabHoverPreview bar={ref} />
    </section>
  );
}
