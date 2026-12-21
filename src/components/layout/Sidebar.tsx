import { useMemo, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useUiStore } from '../../store/useUiStore';
import { useAppSettingsStore } from '../../store/useAppSettingsStore';
import { useOrderedSubscriptions } from '../../lib/useOrderedSubscriptions';
import { useSubscriptionStore } from '../../store/useSubscriptionStore';
import { useSyncActivityStore } from '../../store/useSyncActivityStore';
import { SidebarItem } from '../ui/SidebarItem';
import { SidebarNavIcon, type SidebarNavIconName } from '../ui/SidebarNavIcon';
import { ShortsIcon, ShortsAIcon } from '../ui/ShortsIcon';
import { SectionHeader, SubscriptionsNav } from './SidebarSections';
import { SidebarFeeds } from './SidebarFeeds';
import { SidebarGroups } from './SidebarGroups';
import { SidebarTabs } from './SidebarTabs';
import { getString } from '../../lib/i18n/index';
import { announceHomeReselected } from '../../lib/homeReselect';
import { openInNewTab } from '../../lib/openTarget';
import { useShortsEnabled } from '../../lib/useShortsContent';
import { useMusicEnabled } from '../../lib/useMusicContent';
import { SETTINGS } from '../../lib/settings/schema';
import { showsGroups, useOrganizeMode } from '../../lib/subscriptionOrganizeMode';
import { useNotesEnabled } from '../../lib/useNotes';
import { useTitlesEnabled } from '../../lib/titles/useTitlesEnabled';

type SidebarProps = {
  mode?: 'normal' | 'overlay';
};

const navIcon = (name: SidebarNavIconName, variant: 'outline' | 'filled' = 'outline') => (
  <SidebarNavIcon name={name} variant={variant} className="h-6 w-6 shrink-0" />
);

function navIconPair(name: SidebarNavIconName) {
  return {
    icon: navIcon(name, 'outline'),
    activeIcon: navIcon(name, 'filled'),
  };
}

/** A small turning badge on an icon while linked devices sync, visible collapsed or not. */
function withSyncBadge(icon: ReactNode, syncing: boolean): ReactNode {
  if (!syncing) return icon;
  return (
    <span className="relative">
      {icon}
      <RefreshCw className="absolute -bottom-1 -end-1.5 h-3 w-3 animate-spin rounded-full bg-surface text-chrome-neutral-300" />
    </span>
  );
}

const shortsNavIconPair = {
  icon: <ShortsIcon className="h-6 w-6 shrink-0" />,
  activeIcon: <ShortsAIcon className="h-6 w-6 shrink-0" />,
};

const divider = <hr className="mx-4 my-3 border-chrome-neutral-800/50" />;

export function Sidebar({ mode = 'normal' }: SidebarProps) {
  const isSidebarExpanded = useUiStore((s) => s.isSidebarExpanded);
  const isSubsSectionCollapsed = useUiStore((s) => s.isSubsSectionCollapsed);
  const toggleSubsSection = useUiStore((s) => s.toggleSubsSection);
  const setWatchSidebarOpen = useUiStore((s) => s.setWatchSidebarOpen);
  const { channels: subscriptions, pinnedCount } = useOrderedSubscriptions();
  const location = useLocation();
  const [subsExpanded, setSubsExpanded] = useState(false);
  const shortsNavEnabled = useAppSettingsStore((state) => state.values[SETTINGS.SHORTS_NAVIGATION_ENABLED] !== 'false');
  const shortsEnabled = useShortsEnabled();
  const showShortsNav = shortsEnabled && shortsNavEnabled;
  const musicEnabled = useMusicEnabled();
  const musicNavEnabled = useAppSettingsStore((state) => state.values[SETTINGS.MUSIC_NAVIGATION_ENABLED] !== 'false');
  const showMusicNav = musicEnabled && musicNavEnabled;
  const showCategoriesNav = useAppSettingsStore((state) => state.values[SETTINGS.CATEGORIES_NAV_TAB_ENABLED] !== 'false');
  const sidebarGroups = useAppSettingsStore((state) => state.values[SETTINGS.SUBS_SIDEBAR_GROUPS] === 'true');
  const groupsShown = showsGroups(useOrganizeMode());
  const showGroups = sidebarGroups && groupsShown;
  const groups = useSubscriptionStore((state) => state.subscriptionGroups);
  // With the groups in the rail, a grouped channel shows inside its folder; pins still show here.
  const looseSubscriptions = useMemo(() => {
    if (!showGroups) return subscriptions;
    const grouped = new Set(groups.flatMap((group) => group.channelIds));
    return subscriptions.filter((channel, index) => index < pinnedCount || !grouped.has(channel.id));
  }, [groups, pinnedCount, showGroups, subscriptions]);
  const notesEnabled = useNotesEnabled();
  const titlesEnabled = useTitlesEnabled();

  const isOverlay = mode === 'overlay';
  const expanded = isOverlay || isSidebarExpanded;
  const collapsed = !expanded;
  const syncing = useSyncActivityStore((state) => state.syncing);

  if (
    !isOverlay &&
    (location.pathname.startsWith('/watch/') ||
      location.pathname.startsWith('/settings'))
  ) {
    return null;
  }

  const closeOverlay = isOverlay ? () => setWatchSidebarOpen(false) : undefined;
  const handleHomeClick = () => {
    closeOverlay?.();
    if (location.pathname === '/') announceHomeReselected();
  };

  return (
    <aside
      data-expanded={expanded}
      className={
        isOverlay
          ? 'flex h-full w-60 shrink-0 flex-col bg-background'
          : 'sidebar-rail hidden shrink-0 overflow-hidden bg-background sm:flex'
      }
    >
      {/* Always 240 px wide, so labels never rewrap while the rail opens and closes. */}
      <div className="flex min-h-0 w-60 flex-1 flex-col overflow-y-auto overflow-x-hidden py-2">
        <nav className="flex flex-col gap-1.5">
          <SidebarItem onOpenInNewTab={openInNewTab} to="/" end {...navIconPair('home')} label={getString('home')} onClick={handleHomeClick} collapsed={collapsed} />
          <SidebarItem onOpenInNewTab={openInNewTab} to="/feed" {...navIconPair('feed')} label={getString('sidebar_flowneuron')} onClick={closeOverlay} collapsed={collapsed} />
          {showShortsNav && <SidebarItem onOpenInNewTab={openInNewTab} to="/shorts" {...shortsNavIconPair} label={getString('sidebar_shorts')} onClick={closeOverlay} collapsed={collapsed} />}
          {showCategoriesNav && <SidebarItem onOpenInNewTab={openInNewTab} to="/explore" {...navIconPair('explore')} label={getString('sidebar_explore')} onClick={closeOverlay} collapsed={collapsed} />}
          {showMusicNav && <SidebarItem onOpenInNewTab={openInNewTab} to="/music" {...navIconPair('music')} label={getString('sidebar_music')} onClick={closeOverlay} collapsed={collapsed} />}
          {titlesEnabled && <SidebarItem onOpenInNewTab={openInNewTab} to="/titles" {...navIconPair('titles')} label={getString('titles_nav')} onClick={closeOverlay} collapsed={collapsed} />}
        </nav>

        <SidebarTabs collapsed={collapsed} onNavigate={closeOverlay} />

        {/* The rail's two icons and the full sections share one spot and cross-fade. */}
        <div className="grid">
          <nav className="sidebar-when-collapsed flex flex-col gap-1.5 [grid-area:1/1]">
            <SidebarItem onOpenInNewTab={openInNewTab} to="/subscriptions" {...navIconPair('subscriptions')} label={getString('sidebar_subscriptions')} collapsed={collapsed} />
            <SidebarItem onOpenInNewTab={openInNewTab} to="/library" {...navIconPair('you')} label={getString('sidebar_you')} collapsed={collapsed} />
          </nav>

          <div className="sidebar-when-expanded [grid-area:1/1]">
            {divider}
            <section>
              <SectionHeader
                label={getString('sidebar_subscriptions')}
                to="/subscriptions"
                onClick={closeOverlay}
                collapsed={isSubsSectionCollapsed}
                onToggleCollapse={toggleSubsSection}
              />
              {!isSubsSectionCollapsed && <SidebarFeeds closeOverlay={closeOverlay} />}
              {!isSubsSectionCollapsed && showGroups && <SidebarGroups channels={subscriptions} pinnedCount={pinnedCount} closeOverlay={closeOverlay} />}
              {!isSubsSectionCollapsed && (
                <SubscriptionsNav
                  subscriptions={looseSubscriptions}
                  pinnedCount={pinnedCount}
                  subsExpanded={subsExpanded}
                  onToggleExpanded={() => setSubsExpanded(!subsExpanded)}
                  closeOverlay={closeOverlay}
                />
              )}
            </section>

            {divider}

            <section>
              <SectionHeader label={getString('sidebar_you')} to="/library" onClick={closeOverlay} />
              <nav className="mt-1 flex flex-col gap-1.5">
                <SidebarItem onOpenInNewTab={openInNewTab} to="/history" {...navIconPair('history')} label={getString('library_history_label')} onClick={closeOverlay} />
                <SidebarItem onOpenInNewTab={openInNewTab} to="/playlists" {...navIconPair('playlists')} label={getString('library_playlists_label')} onClick={closeOverlay} />
                {musicEnabled && <SidebarItem onOpenInNewTab={openInNewTab} to="/albums" {...navIconPair('albums')} label={getString('albums_title')} onClick={closeOverlay} />}
                <SidebarItem onOpenInNewTab={openInNewTab} to="/watch-later" {...navIconPair('watchLater')} label={getString('library_watch_later_label')} onClick={closeOverlay} />
                {shortsEnabled && <SidebarItem onOpenInNewTab={openInNewTab} to="/saved-shorts" {...shortsNavIconPair} label={getString('library_saved_shorts_label')} onClick={closeOverlay} />}
                <SidebarItem onOpenInNewTab={openInNewTab} to="/liked" {...navIconPair('liked')} label={getString('library_likes_label')} onClick={closeOverlay} />
                {notesEnabled && (
                  <SidebarItem onOpenInNewTab={openInNewTab} to="/notes" {...navIconPair('notes')} label={getString('notes_title')} onClick={closeOverlay} />
                )}
                <SidebarItem onOpenInNewTab={openInNewTab} to="/downloads" {...navIconPair('downloads')} label={getString('library_downloads_label')} onClick={closeOverlay} />
                <SidebarItem onOpenInNewTab={openInNewTab} to="/local-media" {...navIconPair('localMedia')} label={getString('library_local_media_label')} onClick={closeOverlay} />
              </nav>
            </section>
          </div>
        </div>

        {/* Sync, Extensions and Support stay in the rail; Settings is already in the top bar. */}
        <div className="mt-auto">
          <div className="sidebar-when-expanded">
            {divider}
            <nav className="mb-1.5 flex flex-col">
              <SidebarItem onOpenInNewTab={openInNewTab} to="/settings" {...navIconPair('settings')} label={getString('settings_title')} onClick={closeOverlay} />
            </nav>
          </div>
          <nav className="flex flex-col gap-1.5">
            <SidebarItem
              onOpenInNewTab={openInNewTab}
              to="/sync"
              icon={withSyncBadge(navIcon('sync', 'outline'), syncing)}
              activeIcon={withSyncBadge(navIcon('sync', 'filled'), syncing)}
              label={getString('sidebar_sync')}
              onClick={closeOverlay}
              collapsed={collapsed}
            />
            <SidebarItem onOpenInNewTab={openInNewTab} to="/sponsorblock" {...navIconPair('extensions')} label={getString('sidebar_extensions')} onClick={closeOverlay} collapsed={collapsed} />
            <SidebarItem onOpenInNewTab={openInNewTab} to="/support" {...navIconPair('support')} label={getString('sidebar_support')} onClick={closeOverlay} collapsed={collapsed} />
          </nav>
        </div>
      </div>
    </aside>
  );
}
