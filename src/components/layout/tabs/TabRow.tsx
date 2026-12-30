import type { MouseEvent } from 'react';
import { Search } from 'lucide-react';
import { useTabsStore } from '../../../store/useTabsStore';
import { usePlayerStore } from '../../../store/usePlayerStore';
import { useSubscriptionStore } from '../../../store/useSubscriptionStore';
import { currentEntry, type TabHistory } from '../../../lib/tabs/tabHistory';
import { tabIconFor, type TabIcon } from '../../../lib/tabs/tabPage';
import { resolveTabLabel } from '../../../lib/tabs/tabLabel';
import { closeTabWithPlayback, switchToTab } from '../../../lib/tabs/tabPlayback';
import { watchVideoIdFromPath } from '../../../lib/watchRouteSync';
import { upgradeAvatarUrl, avatarSize } from '../../../lib/thumbnails';
import { useProxiedImageUrl } from '../../../lib/useProxiedImageUrl';
import { getString } from '../../../lib/i18n/index';
import { growFromPoint } from '../../../lib/direction';
import type { TabSelectionControls } from '../../../lib/tabs/useTabSelection';
import type { TabLayout } from '../../../lib/tabs/tabLayout';
import { TabBarItem } from '../../ui/TabBarItem';
import { TabRailItem } from '../../ui/TabRailItem';
import { SidebarNavIcon } from '../../ui/SidebarNavIcon';
import { ShortsIcon } from '../../ui/ShortsIcon';
import type { MenuAnchor } from '../../ui/AnchoredPortalMenu';

function TabImage({ src, round }: { src: string | undefined; round: boolean }) {
  const proxied = useProxiedImageUrl(src);
  const shape = round ? 'rounded-full' : 'rounded-md';
  if (!proxied) return <span className={`block h-6 w-6 ${shape} bg-surface-container-high`} />;
  return <img src={proxied} alt="" className={`h-6 w-6 ${shape} object-cover`} />;
}

/** One picture for the tab and its hover card, so the card has it at once. */
export const tabVideoThumbnail = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

export function TabIconView({ icon }: { icon: TabIcon }) {
  const avatar = useSubscriptionStore((s) =>
    icon.kind === 'channel' ? s.subscriptions.find((channel) => channel.id === icon.channelId)?.avatarUrl : undefined,
  );
  if (icon.kind === 'video') return <TabImage src={tabVideoThumbnail(icon.videoId)} round={false} />;
  if (icon.kind === 'channel') {
    return avatar ? <TabImage src={upgradeAvatarUrl(avatar, avatarSize(24))} round /> : <SidebarNavIcon name="subscriptions" className="h-6 w-6" />;
  }
  if (icon.kind === 'shorts') return <ShortsIcon className="h-6 w-6" />;
  if (icon.kind === 'search') return <Search className="h-6 w-6" strokeWidth={1.6} />;
  return <SidebarNavIcon name={icon.name} className="h-6 w-6" />;
}

/** The name a tab shows, kept current while its video plays. */
export function useTabLabel(tab: TabHistory): string {
  const title = useTabsStore((s) => s.titles[tab.id]);
  const parked = useTabsStore((s) => s.parked[tab.id]);
  const watchId = watchVideoIdFromPath(currentEntry(tab).pathname);
  const playerTitle = usePlayerStore((s) => (watchId && s.currentVideo?.id === watchId ? s.currentVideo.title : null));
  return resolveTabLabel(tab, { title, parked, playerTitle });
}

interface TabRowProps {
  tab: TabHistory;
  layout: TabLayout;
  /** The rail shows icons only. */
  collapsed: boolean;
  /** The line classes of the stack the tab is in, if any. */
  stackLineClass?: string;
  selection: TabSelectionControls;
  onNavigate?: () => void;
  onOpenMenu: (tabId: string, anchor: MenuAnchor) => void;
}

export function TabRow({ tab, layout, collapsed, stackLineClass, selection, onNavigate, onOpenMenu }: TabRowProps) {
  const active = useTabsStore((s) => s.activeId === tab.id);
  const playing = useTabsStore((s) => s.playerTabId === tab.id);
  const label = useTabLabel(tab);

  const item = {
    label,
    icon: <TabIconView icon={tabIconFor(currentEntry(tab).pathname)} />,
    active,
    playing,
    selected: selection.selection.ids.has(tab.id),
    selectedLabel: getString('tabs_selected'),
    stackLineClass,
    closeLabel: getString('tabs_close'),
    playingLabel: getString('tabs_playing'),
    onSelect: (event: MouseEvent) => {
      if (selection.selectFromClick(tab.id, event)) return;
      switchToTab(tab.id);
      onNavigate?.();
    },
    onClose: () => closeTabWithPlayback(tab.id),
    onOpenMenu: (point: { x: number; y: number }) => onOpenMenu(tab.id, { top: point.y, ...growFromPoint(point.x) }),
  };
  return layout === 'horizontal' ? <TabBarItem {...item} /> : <TabRailItem {...item} collapsed={collapsed} />;
}
