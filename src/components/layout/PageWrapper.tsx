import { Suspense, useEffect, useRef } from 'react';
import { getString } from '../../lib/i18n/index';
import { Topbar } from './Topbar';
import { Sidebar } from './Sidebar';
import { TopTabs } from './TopTabs';
import { useShownTabLayout } from '../../lib/tabs/tabLayout';
import { useTabSnapshots } from '../../lib/tabs/useTabSnapshots';
import { NavigationType, Outlet, useLocation } from 'react-router-dom';
import { useUiStore } from '../../store/useUiStore';
import { useTabsStore } from '../../store/useTabsStore';
import { ScrollContainerContext } from '../../lib/useScrollContainer';
import { usePageEnterMotion } from '../../lib/usePageEnterMotion';
import { usePageKeyScroll } from '../../lib/usePageKeyScroll';
import { SIDEBAR_MENU_BUTTON_ID } from './Topbar';
import { PAGE_SCROLL_SCOPE, usePageScrollMemory } from '../../lib/tabs/usePageScrollMemory';
import { useSidebarDrawer } from '../../lib/useSidebarDrawer';
import { PAGE_PANE_ID } from '../../lib/gestures/swipeBadge';

export function PageWrapper() {
  const location = useLocation();
  // Per-field, not a bare `useUiStore()`: the store also carries `searchQuery`,
  // so a selectorless subscription re-rendered the whole routed page — feed and
  // every mounted card included — on each keystroke in the search box.
  const isWatchSidebarOpen = useUiStore((s) => s.isWatchSidebarOpen);
  const setWatchSidebarOpen = useUiStore((s) => s.setWatchSidebarOpen);
  const isWatchPage = location.pathname.startsWith('/watch/');
  const usesDrawer = useSidebarDrawer();
  useTabSnapshots();
  const tabBarShown = useShownTabLayout() === 'horizontal';
  const isPlaylistDetailsPage =
    location.pathname.startsWith('/playlist/') ||
    location.pathname === '/watch-later';
  const isMusicCollectionPage =
    location.pathname.startsWith('/music/album/') ||
    location.pathname.startsWith('/music/playlist/');
  const isHistoryPage = location.pathname === '/history';
  const isSettingsPage = location.pathname === '/settings';

  const mainRef = useRef<HTMLElement>(null);
  const historyStep = useTabsStore((state) =>
    state.action === NavigationType.Pop && state.cause === 'history' ? state.lastStep : 0,
  );
  // The watch page only fades: its player is a separate frame that follows the page's slot.
  usePageEnterMotion(mainRef, location.pathname, !isWatchPage, historyStep);

  usePageScrollMemory(mainRef, PAGE_SCROLL_SCOPE);
  usePageKeyScroll(mainRef);

  // Leaving by Back, search or the mini player must not leave the drawer open for the next visit,
  // nor widening the window past the point where the rail shows again.
  useEffect(() => {
    setWatchSidebarOpen(false);
  }, [location.pathname, usesDrawer, setWatchSidebarOpen]);

  const drawerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isWatchSidebarOpen) return;
    drawerRef.current?.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.fullscreenElement) return;
      setWatchSidebarOpen(false);
      document.getElementById(SIDEBAR_MENU_BUTTON_ID)?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isWatchSidebarOpen, setWatchSidebarOpen]);

  return (
    <div className="flex h-full flex-col bg-background text-chrome-zinc-100 overflow-hidden font-sans">
      <Topbar />
      {tabBarShown && <TopTabs />}
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <main
          ref={mainRef}
          id={PAGE_PANE_ID}
          className={
            isPlaylistDetailsPage
              || isMusicCollectionPage
              || isHistoryPage
              || isSettingsPage
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "flex-1 overflow-y-auto pb-app-chrome"
          }
        >
          {/*
            Pages cannot find this element on their own — they render inside it,
            and their own root is an auto-height block whose overflow never
            engages. Anything needing the real scrollport reads it from here.
          */}
          <ScrollContainerContext.Provider value={mainRef}>
            {/* Some pages load on first visit (see App.tsx). Their files are local, so the gap is a frame or two. */}
            <Suspense fallback={null}>
              <Outlet />
            </Suspense>
          </ScrollContainerContext.Provider>
        </main>
      </div>
      {usesDrawer && (
        <div
          data-open={isWatchSidebarOpen}
          inert={!isWatchSidebarOpen}
          className={`fixed inset-x-0 bottom-0 top-[calc(var(--app-titlebar-height)+3.5rem+var(--app-tabbar-height,0px))] z-50 flex ${
            isWatchSidebarOpen ? '' : 'pointer-events-none'
          }`}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label={getString('sidebar_close')}
            className="sidebar-scrim absolute inset-0 bg-chrome-black/60"
            onClick={() => setWatchSidebarOpen(false)}
          />
          <div ref={drawerRef} className="sidebar-drawer relative h-full">
            <Sidebar mode="overlay" />
          </div>
        </div>
      )}
    </div>
  );
}
