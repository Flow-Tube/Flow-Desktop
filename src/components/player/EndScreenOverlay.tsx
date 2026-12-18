import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { ChevronDown, Eye, EyeOff, ListVideo } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { interfaceDir, joinIsolated } from "../../lib/direction";
import { useElementSize } from "../../lib/useElementSize";
import { useMediaTime } from "../../lib/useMediaTime";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { useRichTargetHandler } from "../../lib/useRichTargetHandler";
import { hideEndScreensForChannel, showEndScreensForChannel } from "../../lib/useEndScreen";
import { endScreenElementBox, endScreenElementsJumpedOver, pictureBox, visibleEndScreenElements, type Box } from "../../lib/player/endScreen";
import { usePlayerStore, type VideoFit } from "../../store/usePlayerStore";
import { useUiStore } from "../../store/useUiStore";
import type { EndScreen, EndScreenElement } from "../../types/video";
import { moveMenuFocus } from "../ui/menuFocus";
import { SubscribeButton } from "../ui/SubscribeButton";

interface EndScreenOverlayProps {
  endScreen: EndScreen;
  videoRef: RefObject<HTMLVideoElement | null>;
  frameRef: RefObject<HTMLDivElement | null>;
  fit: VideoFit;
}

/** The video's own size, once its metadata has loaded. */
function useVideoSize(videoRef: RefObject<HTMLVideoElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const sync = () => setSize((current) =>
      current.width === video.videoWidth && current.height === video.videoHeight
        ? current
        : { width: video.videoWidth, height: video.videoHeight });
    sync();
    video.addEventListener("loadedmetadata", sync);
    video.addEventListener("resize", sync);
    return () => {
      video.removeEventListener("loadedmetadata", sync);
      video.removeEventListener("resize", sync);
    };
  }, [videoRef]);
  return size;
}

function boxStyle(box: Box) {
  return { left: box.left, top: box.top, width: box.width, height: box.height };
}

function ChannelCard({ element, box, onOpen }: { element: EndScreenElement; box: Box; onOpen: () => void }) {
  const image = useProxiedImageUrl(element.imageUrl ?? null);
  const channelId = element.target.kind === "channel" ? element.target.channelId : null;
  return (
    <div className="group pointer-events-auto absolute" style={boxStyle(box)}>
      <button
        type="button"
        // A channel's metadata is its whole About text, too long to read out.
        aria-label={element.title}
        onClick={(event) => {
          event.stopPropagation();
          onOpen();
        }}
        className="h-full w-full overflow-hidden rounded-full bg-chrome-black ring-1 ring-chrome-white/30 transition-shadow duration-200 ease-out hover:ring-2 hover:ring-chrome-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {image && <img src={image} alt="" className="h-full w-full object-cover" />}
      </button>
      {element.isSubscribe && channelId && (
        <div className="invisible absolute left-1/2 top-full z-10 w-56 -translate-x-1/2 pt-2 opacity-0 transition-opacity duration-200 ease-out group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
          <div
            dir={interfaceDir()}
            onClick={(event) => event.stopPropagation()}
            className="flex flex-col gap-2 rounded-2xl border border-outline-soft bg-surface-container-high p-3 text-sm shadow-2xl"
          >
            <span dir="auto" className="truncate font-medium text-chrome-neutral-100">{element.title}</span>
            <SubscribeButton channelId={channelId} channelName={element.title} avatarUrl={element.imageUrl ?? undefined} size="sm" />
          </div>
        </div>
      )}
    </div>
  );
}

function PictureCard({ element, box, onOpen }: { element: EndScreenElement; box: Box; onOpen: () => void }) {
  const image = useProxiedImageUrl(element.imageUrl ?? null);
  const badge = element.style === "playlist" ? element.playlistLength : element.lengthText;
  return (
    <button
      type="button"
      aria-label={joinIsolated([element.title, element.metadata])}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      style={boxStyle(box)}
      className="group pointer-events-auto absolute overflow-hidden rounded-xl bg-chrome-black text-start ring-1 ring-chrome-white/30 transition-shadow duration-200 ease-out hover:ring-2 hover:ring-chrome-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {image && <img src={image} alt="" className="h-full w-full object-cover" />}
      {badge && (
        <span className="absolute bottom-1.5 end-1.5 flex items-center gap-1 rounded bg-chrome-black/80 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-chrome-white">
          {element.style === "playlist" && <ListVideo className="h-3.5 w-3.5" />}
          {badge}
        </span>
      )}
      <span className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-chrome-black/85 to-transparent p-2 opacity-0 transition-opacity duration-200 ease-out group-hover:opacity-100 group-focus-visible:opacity-100">
        <span dir="auto" className="line-clamp-2 text-sm font-semibold text-chrome-white">{element.title}</span>
        {element.metadata && <span dir="auto" className="truncate text-xs text-chrome-neutral-300">{element.metadata}</span>}
      </span>
    </button>
  );
}

function HideControl({ videoId, hidden, onToggle }: { videoId: string; hidden: boolean; onToggle: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const channelId = usePlayerStore((s) => (s.currentVideo?.id === videoId ? s.currentVideo.channelId : null));
  const channelName = usePlayerStore((s) => (s.currentVideo?.id === videoId ? s.currentVideo.channelName : null));

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.parentElement?.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [menuOpen]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      setMenuOpen(false);
    } else if (moveMenuFocus(event.currentTarget, event.key)) {
      event.preventDefault();
    }
  };

  const hideChannel = (id: string) => {
    setMenuOpen(false);
    void hideEndScreensForChannel(id).then((saved) => {
      if (!saved) return;
      useUiStore.getState().showToast({
        message: getString("player_end_screen_hidden_channel", channelName || id),
        actions: [{ label: getString("undo"), onSelect: () => void showEndScreensForChannel(id) }],
      });
    });
  };

  const pill = "flex items-center bg-chrome-black/60 py-1 text-xs font-medium text-chrome-white transition-colors duration-200 ease-out hover:bg-chrome-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const ToggleIcon = hidden ? Eye : EyeOff;
  return (
    <div className="pointer-events-auto absolute end-3 top-3 flex" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        onClick={onToggle}
        onContextMenu={(event) => {
          if (!channelId) return;
          event.preventDefault();
          event.stopPropagation();
          setMenuOpen(true);
        }}
        className={`${pill} gap-1.5 ${channelId ? "rounded-s-full ps-3 pe-2.5" : "rounded-full px-3"}`}
      >
        <ToggleIcon className="h-3.5 w-3.5" />
        {getString(hidden ? "player_end_screen_show" : "player_end_screen_hide")}
      </button>
      {channelId && (
        <button
          type="button"
          aria-label={getString("player_end_screen_options")}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((value) => !value)}
          className={`${pill} rounded-e-full border-s border-chrome-white/20 ps-1.5 pe-2`}
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      )}
      {menuOpen && channelId && (
        <div
          ref={menuRef}
          role="menu"
          dir={interfaceDir()}
          onKeyDown={onKeyDown}
          className="absolute end-0 top-full mt-1.5 w-max min-w-60 max-w-80 rounded-lg border border-outline-soft bg-surface-container-high p-1.5 text-sm text-chrome-neutral-200 shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            className="flex h-9 w-full items-center rounded-md px-2.5 text-start transition-colors duration-150 ease-out hover:bg-surface-container-highest focus-visible:bg-surface-container-highest focus-visible:outline-none"
            onClick={() => hideChannel(channelId)}
          >
            <span dir="auto" className="truncate">{getString("player_end_screen_hide_channel", channelName || channelId)}</span>
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The creator's end screen over the last seconds of the video: each card at its place on the
 * picture, wherever Resize puts the picture, with a Hide and Show toggle in the corner. Its time
 * comes from the video element, so the player doesn't re-render as it plays.
 */
export function EndScreenOverlay({ endScreen, videoRef, frameRef, fit }: EndScreenOverlayProps) {
  const time = useMediaTime(videoRef);
  const frame = useElementSize(frameRef);
  const video = useVideoSize(videoRef);
  const openTarget = useRichTargetHandler();
  const videoId = usePlayerStore((s) => s.currentVideo?.id ?? "");
  const [hiddenVideoId, setHiddenVideoId] = useState<string | null>(null);
  const timeMs = time * 1000;
  const previousMsRef = useRef(timeMs);
  const [jumpedOver, setJumpedOver] = useState<ReadonlySet<EndScreenElement>>(() => new Set());

  useEffect(() => {
    const next = endScreenElementsJumpedOver(endScreen.elements, previousMsRef.current, timeMs, jumpedOver);
    previousMsRef.current = timeMs;
    if (next !== jumpedOver) setJumpedOver(next);
  }, [endScreen, timeMs, jumpedOver]);

  const elements = visibleEndScreenElements(endScreen.elements, timeMs, jumpedOver);
  const picture = pictureBox(frame.width, frame.height, video.width, video.height, fit);
  if (elements.length === 0 || !picture) return null;
  const hidden = hiddenVideoId === videoId;

  return (
    <div className="pointer-events-none absolute inset-0 z-[17] overflow-hidden animate-fade-in">
      {!hidden && elements.map((element, index) => {
        const box = endScreenElementBox(element, picture);
        const open = () => openTarget(element.target);
        return element.style === "channel" ? (
          <ChannelCard key={index} element={element} box={box} onOpen={open} />
        ) : (
          <PictureCard key={index} element={element} box={box} onOpen={open} />
        );
      })}
      <HideControl videoId={videoId} hidden={hidden} onToggle={() => setHiddenVideoId(hidden ? null : videoId)} />
    </div>
  );
}
