import { useTabsStore } from '../../store/useTabsStore';
import { useShownTabLayout } from '../../lib/tabs/tabLayout';
import { getString } from '../../lib/i18n/index';
import { TabList } from './tabs/TabList';
import { TabListActions } from './tabs/TabListActions';

/** Open tabs and tab stacks in the side rail. Hidden while the window has a single tab. */
export function SidebarTabs({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  if (useShownTabLayout() !== 'vertical') return null;

  const newTab = () => {
    useTabsStore.getState().openTab('/', { activate: true, outsideStack: true });
    onNavigate?.();
  };

  return (
    <section aria-label={getString('tabs_section')}>
      <hr className="mx-4 my-3 border-chrome-neutral-800/50" />
      {!collapsed && (
        <div className="flex items-center justify-between py-1 ps-5 pe-3">
          <span className="text-base font-semibold text-chrome-neutral-100">{getString('tabs_section')}</span>
          <TabListActions onNewTab={newTab} />
        </div>
      )}
      <TabList layout="vertical" collapsed={collapsed} onNewTab={newTab} onNavigate={onNavigate} />
    </section>
  );
}
