import { useEffect, useState } from "react";

import { getString } from "../../lib/i18n/index";
import { APP_TITLEBAR_HEIGHT, IS_MACOS_RUNTIME } from "../../lib/platform";
import { useNativeWindowTitle } from "../../lib/useNativeWindowTitle";
import { useResolvedWindowTitle } from "../../lib/useResolvedWindowTitle";
import { useWindowControls } from "../../lib/useWindowControls";
import { usePlayerStore, videoFillsWindow } from "../../store/usePlayerStore";
import { WindowResizeEdges } from "../ui/WindowResizeEdges";
import { WindowButtons } from "./WindowButtons";
import { drawsOwnFrame, MAC_BUTTON_STRIP_HEIGHT, showsTitleBar, useMacButtonsInTopBar, useWindowButtonsPlace } from "../../lib/windowButtons";

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

/** The bar itself: drag area, window title and the window buttons. */
function Bar({ className }: { className: string }) {
  const { text, section } = useResolvedWindowTitle();
  return (
    <div style={{ height: APP_TITLEBAR_HEIGHT }} className={cx("z-[100] flex shrink-0 select-none items-center border-b border-outline-variant/60 bg-background", className)}>
      <div data-tauri-drag-region className="absolute inset-0" />

      <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-40">
        {text && (
          <span dir="auto"
            className={cx(
              "max-w-full truncate text-center text-xs",
              section
                ? "font-semibold uppercase tracking-[0.14em] text-on-surface-variant"
                : "font-medium tracking-wide text-on-surface"
            )}
          >
            {text}
          </span>
        )}
      </div>

      <div className="ms-auto h-full">
        <WindowButtons variant="titlebar" />
      </div>
    </div>
  );
}

/**
 * Flow's own title bar on Linux and Windows, where the window has no system chrome. The window
 * title and the resize edges stay even when the bar itself is hidden (Settings > Appearance >
 * Window buttons). In a window made fullscreen with F11 the bar takes no room, and shows over the
 * page while the pointer is at the top edge (#931). It does the same over a video that fills the
 * window, which would otherwise leave nothing to move, resize or close the window by (#1143).
 */
export function TitleBar({ shown, revealable = false }: { shown: boolean; revealable?: boolean }) {
  const { text } = useResolvedWindowTitle();
  const { isMaximized, isFullscreen } = useWindowControls();
  const place = useWindowButtonsPlace();
  const ownFrame = drawsOwnFrame(place);
  const filled = usePlayerStore(videoFillsWindow);
  const macInTopBar = useMacButtonsInTopBar();
  // The video also covers the top bar, so buttons that live there need the title bar too.
  const reveals = revealable || (filled && showsTitleBar(place, false));
  const [revealed, setRevealed] = useState(false);
  useNativeWindowTitle(text || getString('app_name'));

  useEffect(() => {
    if (!reveals) setRevealed(false);
  }, [reveals]);

  useEffect(() => {
    if (!revealed) return;
    const hide = () => setRevealed(false);
    // The resize edges lie over the bar, so leaving it is judged by place, not by element.
    const onPointerOver = (event: PointerEvent) => {
      if (event.clientY >= APP_TITLEBAR_HEIGHT) hide();
    };
    document.addEventListener("pointerover", onPointerOver);
    document.documentElement.addEventListener("pointerleave", hide);
    return () => {
      document.removeEventListener("pointerover", onPointerOver);
      document.documentElement.removeEventListener("pointerleave", hide);
    };
  }, [revealed]);

  // macOS draws its own bar. With the traffic lights over the top bar, a screen without one
  // keeps a strip for them to sit in and the window to be dragged by.
  if (IS_MACOS_RUNTIME) {
    return (
      <>
        {shown && <div data-tauri-drag-region style={{ height: MAC_BUTTON_STRIP_HEIGHT }} className="shrink-0 bg-background" />}
        {filled && macInTopBar && <div data-tauri-drag-region style={{ height: MAC_BUTTON_STRIP_HEIGHT }} className="fixed inset-x-0 top-0 z-[310]" />}
      </>
    );
  }

  // Above the video, which covers the window at z-300. The strip that reveals the bar goes over the
  // resize edges too, or they would take the pointer first.
  const layer = filled ? "z-[310]" : "z-[100]";
  return (
    <>
      {shown && <Bar className="relative" />}
      {reveals && (revealed ? (
        <div className={cx("fixed inset-x-0 top-0", layer)}>
          <Bar className="relative" />
        </div>
      ) : (
        <div aria-hidden="true" className={cx("fixed inset-x-0 top-0 h-1", filled ? "z-[330]" : layer)} onPointerEnter={() => setRevealed(true)} />
      ))}
      {/* A maximized or fullscreen window can't be resized, so its edges would
          only show a resize cursor over controls that still look clickable (#75).
          The system's frame brings its own edges. */}
      {ownFrame && !isMaximized && !isFullscreen && <WindowResizeEdges zIndexClass={filled ? "z-[320]" : undefined} />}
    </>
  );
}
