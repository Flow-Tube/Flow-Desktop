import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { useLocation } from "react-router-dom";
import { Headphones, Loader2, Pause, Play, X } from "lucide-react";

import { useReserveBottomSpace } from "../../lib/bottomChrome";
import { OPEN_AUDIO_ONLY_CARD_EVENT } from "../../lib/nowPlayingTarget";
import { getString } from "../../lib/i18n/index";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { useAudioOnlyVideoStore } from "../../store/useAudioOnlyVideoStore";
import { useUiStore } from "../../store/useUiStore";
import { AudioOnlyCard } from "./AudioOnlyCard";

const BUTTON =
  "grid h-11 w-11 shrink-0 place-items-center rounded-full text-chrome-neutral-100 transition-transform duration-200 ease-out active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** A video that is only listened to: what plays, back to the picture, pause and close. */
export function AudioOnlyBar() {
  const location = useLocation();
  const hasToast = useUiStore((s) => s.toast !== null);
  const video = useAudioOnlyVideoStore((s) => s.video);
  const isPlaying = useAudioOnlyVideoStore((s) => s.isPlaying);
  const isLoading = useAudioOnlyVideoStore((s) => s.isLoading);
  const failed = useAudioOnlyVideoStore((s) => s.error !== null);
  const togglePlayPause = useAudioOnlyVideoStore((s) => s.togglePlayPause);
  const returnToVideo = useAudioOnlyVideoStore((s) => s.returnToVideo);
  const stop = useAudioOnlyVideoStore((s) => s.stop);
  const art = useProxiedImageUrl(video?.thumbnailUrl ?? null);
  const barRef = useRef<HTMLDivElement>(null);
  const shown = video !== null && !hasToast && !location.pathname.startsWith("/shorts");
  useReserveBottomSpace(barRef, shown);
  const [cardOpen, setCardOpen] = useState(false);
  const closeCard = useCallback(() => setCardOpen(false), []);
  const listening = video !== null;
  useEffect(() => {
    if (!listening) setCardOpen(false);
  }, [listening]);
  useEffect(() => {
    const onOpenCard = () => {
      if (useAudioOnlyVideoStore.getState().video !== null) setCardOpen(true);
    };
    window.addEventListener(OPEN_AUDIO_ONLY_CARD_EVENT, onOpenCard);
    return () => window.removeEventListener(OPEN_AUDIO_ONLY_CARD_EVENT, onOpenCard);
  }, []);
  const card = <AnimatePresence>{cardOpen && listening && <AudioOnlyCard key="card" onClose={closeCard} />}</AnimatePresence>;
  if (!video || !shown) return card;

  const detail = failed ? getString("ios_widget_failed") : [getString("ios_audio_only"), video.channelName].filter(Boolean).join(" · ");

  return (
    <>
    {card}
    <div
      ref={barRef}
      data-audio-only-bar
      data-docked-bar
      className="fixed bottom-[max(1.5rem,calc(var(--ios-mini-player-height,var(--ios-tabbar-height,0px))+0.75rem))] left-1/2 z-40 h-16 w-[min(94%,calc(100vw-24px))] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-outline-soft bg-surface-container-high"
    >
      <div className="flex h-full items-center gap-1 pe-1.5 ps-2.5">
        <button
          type="button"
          aria-label={getString("ios_audio_open_card", video.title)}
          onClick={() => setCardOpen(true)}
          className="flex h-full min-w-0 flex-1 items-center text-start"
        >
          {art && <img src={art} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />}
          <span className="min-w-0 flex-1 ps-2.5" aria-live="polite">
            <span dir="auto" className="block truncate text-sm font-semibold text-chrome-neutral-100">{video.title}</span>
            <span dir="auto" className="block truncate text-xs font-medium text-chrome-neutral-400">{detail}</span>
          </span>
        </button>
        <button type="button" onClick={returnToVideo} aria-label={getString("ios_audio_only_show_video")} className={BUTTON}>
          <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-container-highest">
            <Headphones size={19} />
          </span>
        </button>
        <button type="button" onClick={togglePlayPause} disabled={isLoading} aria-label={getString(isPlaying ? "pause" : "play")} className={BUTTON}>
          {isLoading ? (
            <Loader2 size={20} className="animate-spin" />
          ) : isPlaying ? (
            <Pause size={21} fill="currentColor" />
          ) : (
            <Play size={21} fill="currentColor" className="translate-x-px" />
          )}
        </button>
        <button type="button" onClick={stop} aria-label={getString("close")} className={`${BUTTON} text-chrome-neutral-400`}>
          <X size={19} />
        </button>
      </div>
      <Progress />
    </div>
    </>
  );
}

/** On its own, so the ticking time redraws only this line. */
function Progress() {
  const fraction = useAudioOnlyVideoStore((s) => (s.duration > 0 ? Math.min(1, s.time / s.duration) : 0));
  return (
    <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-chrome-neutral-700">
      <span className="block h-full origin-left bg-primary rtl:origin-right" style={{ transform: `scaleX(${fraction})` }} />
    </span>
  );
}
