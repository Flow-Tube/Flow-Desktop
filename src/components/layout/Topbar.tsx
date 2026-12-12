import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, HatGlasses, PanelLeftClose, PanelLeftOpen, Settings } from 'lucide-react';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUiStore } from '../../store/useUiStore';
import { useAppSettingsStore } from '../../store/useAppSettingsStore';
import Logo from '../common/Logo';
import { IconButton } from '../ui/IconButton';
import { TopbarSearch } from './TopbarSearch';
import { SETTINGS } from '../../lib/settings/schema';
import { getString } from '../../lib/i18n/index';
import { toggleDeepFlow } from '../../lib/deepFlow';
import { NotificationsBell } from '../notifications/NotificationsBell';
import { activeTab, useTabsStore } from '../../store/useTabsStore';
import { ProfileMenuButton } from '../profiles/ProfileMenuButton';
import { useSidebarDrawer } from '../../lib/useSidebarDrawer';
import { IS_MACOS_RUNTIME } from '../../lib/platform';
import { MAC_TRAFFIC_LIGHTS_ROOM, useMacButtonsInTopBar, useWindowButtonsPlace } from '../../lib/windowButtons';
import { readInterfaceZoom } from '../../lib/interfaceZoom';
import { useWindowControls } from '../../lib/useWindowControls';
import { WindowButtons } from './WindowButtons';

/** PageWrapper returns focus here when Escape closes the drawer. */
export const SIDEBAR_MENU_BUTTON_ID = 'sidebar-menu-button';

export function Topbar() {
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const toggleWatchSidebar = useUiStore((s) => s.toggleWatchSidebar);
  const isSidebarExpanded = useUiStore((s) => s.isSidebarExpanded);
  const isWatchSidebarOpen = useUiStore((s) => s.isWatchSidebarOpen);
  const navigate = useNavigate();
  const location = useLocation();
  const isWatchPage = location.pathname.startsWith('/watch/');
  const usesDrawer = useSidebarDrawer();
  // Lets the glow above the player through. Solid again the moment the video reaches the bar,
  // with no fade, so the picture never shows behind the search box.
  const seeThrough = usePlayerStore((s) => s.isAmbientSpreadShown && s.isPlayerBelowTopbar) && isWatchPage;
  const sidebarOpen = usesDrawer ? isWatchSidebarOpen : isSidebarExpanded;
  const showAppLogo = useAppSettingsStore((state) => state.values[SETTINGS.SHOW_APP_LOGO_ICON] !== 'false');
  const deepFlowActive = useAppSettingsStore((state) => state.values[SETTINGS.DEEP_FLOW_ACTIVE] === 'true');
  const showProfile = useAppSettingsStore((state) => state.values[SETTINGS.SHOW_PROFILE_IN_TOP_BAR] !== 'false');
  // The button is the only sign on screen that Deep Flow is on, so it stays while it is.
  const showDeepFlow = useAppSettingsStore((state) => state.values[SETTINGS.SHOW_DEEP_FLOW_BUTTON] !== 'false') || deepFlowActive;
  const canGoBack = useTabsStore((state) => activeTab(state).index > 0);
  const tabCount = useTabsStore((state) => state.tabs.length);
  const canGoForward = useTabsStore((state) => {
    const tab = activeTab(state);
    return tab.index < tab.entries.length - 1;
  });
  const windowButtons = useWindowButtonsPlace();
  const macButtons = useMacButtonsInTopBar();
  const { isFullscreen } = useWindowControls();
  const interfaceZoom = useAppSettingsStore((state) => readInterfaceZoom(state.values[SETTINGS.INTERFACE_ZOOM]));
  // Without the title bar, the top bar's empty space moves the window, and a double click maximizes it.
  const movesWindow = IS_MACOS_RUNTIME ? macButtons : windowButtons === 'topbar' || windowButtons === 'none';
  const dragRegion = movesWindow ? { 'data-tauri-drag-region': true } : {};
  // The traffic lights stay at the physical left in right-to-left layouts, and keep their size in
  // points whatever the interface size. Fullscreen hides them.
  const trafficLightsRoom = macButtons && !isFullscreen ? { paddingLeft: MAC_TRAFFIC_LIGHTS_ROOM / interfaceZoom } : undefined;

  return (
    <header
      {...dragRegion}
      style={trafficLightsRoom}
      className={`sticky top-0 z-40 flex h-14 items-center justify-between border-b border-transparent px-3 ${
        seeThrough ? 'bg-transparent transition-colors duration-200 ease-out' : 'bg-background'
      }`}
    >
      {/* Left */}
      <div {...dragRegion} className="flex min-w-0 items-center gap-2">
        <IconButton
          id={SIDEBAR_MENU_BUTTON_ID}
          aria-label={getString('sidebar_menu')}
          aria-expanded={sidebarOpen}
          onClick={usesDrawer ? toggleWatchSidebar : toggleSidebar}
        >
          {sidebarOpen ? <PanelLeftClose className="rtl:-scale-x-100" /> : <PanelLeftOpen className="rtl:-scale-x-100" />}
        </IconButton>
        {usesDrawer && tabCount > 1 && (
          <IconButton
            aria-label={getString('tabs_show', tabCount)}
            title={getString('tabs_show', tabCount)}
            onClick={toggleWatchSidebar}
          >
            <span className="grid h-5 w-5 place-items-center rounded-md border-[1.5px] border-current font-mono text-[11px] font-semibold leading-none">
              {tabCount > 99 ? '99+' : tabCount}
            </span>
          </IconButton>
        )}
        {showAppLogo && (
          <div className="cursor-pointer" onClick={() => navigate('/')}>
            <Logo size={36} showText={true} />
          </div>
        )}
        <div className="hidden ms-1 items-center sm:flex">
          <IconButton
            title={getString('topbar_back')}
            aria-label={getString('topbar_back')}
            onClick={() => navigate(-1)}
            disabled={!canGoBack}
            className="text-chrome-neutral-300 hover:text-chrome-neutral-100"
          >
            <ArrowLeft className="rtl:-scale-x-100" />
          </IconButton>
          <IconButton
            title={getString('topbar_forward')}
            aria-label={getString('topbar_forward')}
            onClick={() => navigate(1)}
            disabled={!canGoForward}
            className="text-chrome-neutral-300 hover:text-chrome-neutral-100"
          >
            <ArrowRight className="rtl:-scale-x-100" />
          </IconButton>
        </div>
      </div>

      {/* Center - Search */}
      <div {...dragRegion} className="flex max-w-[720px] flex-1 items-center justify-center px-4 md:px-8">
        <TopbarSearch />
      </div>

      {/* Right */}
      <div {...dragRegion} className="flex items-center gap-2">
        <NotificationsBell />
        {showDeepFlow && (
          <IconButton
            onClick={() => {
              void toggleDeepFlow();
            }}
            title={getString(deepFlowActive ? 'deep_flow_topbar_disable' : 'deep_flow_topbar_enable')}
            aria-pressed={deepFlowActive}
            className={deepFlowActive ? 'deep-flow-topbar-active' : undefined}
          >
            <HatGlasses />
          </IconButton>
        )}
        <IconButton onClick={() => navigate('/settings')} title={getString('settings_title')} aria-label={getString('settings_title')}>
          <Settings />
        </IconButton>
        {showProfile && <ProfileMenuButton />}
        {!IS_MACOS_RUNTIME && windowButtons === 'topbar' && (
          <div className="ms-1 border-s border-outline-soft ps-2">
            <WindowButtons variant="topbar" />
          </div>
        )}
      </div>
    </header>
  );
}
