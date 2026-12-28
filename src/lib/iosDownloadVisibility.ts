export interface DownloadDockVisibilityInput {
  adaptive: boolean;
  dialogOpen: boolean;
  musicFullOpen: boolean;
  videoFullscreen: boolean;
  pathname: string;
  watchSheetOpen: boolean;
  drawerOpen: boolean;
  searchActive: boolean;
  modalOpen: boolean;
  hasToast: boolean;
}

/**
 * On adaptive/iOS layouts, the floating download indicator yields to immersive players,
 * overlays, watch sheets, active search, modal dialogs, toasts, and the Downloads page
 * itself so it never covers playback controls or other interactive chrome.
 */
export function isDownloadDockHidden(input: DownloadDockVisibilityInput): boolean {
  if (input.dialogOpen) return true;
  if (!input.adaptive) return false;
  return (
    input.musicFullOpen ||
    input.videoFullscreen ||
    input.watchSheetOpen ||
    input.drawerOpen ||
    input.searchActive ||
    input.modalOpen ||
    input.hasToast ||
    input.pathname.startsWith("/shorts") ||
    input.pathname.startsWith("/downloads") ||
    input.pathname.startsWith("/settings") ||
    input.pathname === "/feed" ||
    input.pathname === "/sponsorblock"
  );
}
