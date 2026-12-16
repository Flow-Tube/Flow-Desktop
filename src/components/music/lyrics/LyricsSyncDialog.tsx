import { useEffect, useRef, useState } from "react";
import { Rewind, FastForward, Undo2 } from "lucide-react";

import { getString } from "../../../lib/i18n/index";
import { musicAudioEngine } from "../../../lib/audio/musicAudioEngine";
import { keyBelongsToTarget } from "../../../lib/shortcuts/target";
import { lrcTime, nextLine, stamp, startTapSync, toLrc, undo, type TapSync } from "../../../lib/lyrics/tapSync";
import { useMusicPlayerStore } from "../../../store/useMusicPlayerStore";
import { Button } from "../../ui/Button";
import { LyricsDialog } from "./LyricsDialog";

const SKIP_SECONDS = 2;
const CLOCK_MS = 100;

const nowMs = () => musicAudioEngine.getCurrentTime() * 1000;

function seekTo(seconds: number) {
  useMusicPlayerStore.getState().seek(Math.max(0, seconds));
}

/**
 * Times the lyrics by hand: the song plays from the start and Space stamps each line as it begins.
 * Saves LRC through `onSave`.
 */
export function LyricsSyncDialog({
  lines,
  onSave,
  onClose,
}: {
  lines: string[];
  onSave: (lrc: string) => void;
  onClose: () => void;
}) {
  const [sync, setSync] = useState<TapSync>(() => startTapSync(lines));
  const [position, setPosition] = useState(0);
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const listRef = useRef<HTMLOListElement | null>(null);
  const next = nextLine(sync);
  const lrc = toLrc(sync);

  useEffect(() => {
    seekTo(0);
    useMusicPlayerStore.getState().play();
    const clock = window.setInterval(() => setPosition(nowMs()), CLOCK_MS);
    return () => window.clearInterval(clock);
  }, []);

  const tap = () => setSync((current) => stamp(current, nowMs()));
  const takeBack = () => {
    const back = undo(syncRef.current);
    setSync(back.sync);
    if (back.timeMs !== null) seekTo(back.timeMs / 1000 - SKIP_SECONDS);
  };
  const skip = (seconds: number) => seekTo(musicAudioEngine.getCurrentTime() + seconds);

  // The keys belong to the dialog while it is open, not to the player behind it.
  const keysRef = useRef({ tap, takeBack, skip });
  keysRef.current = { tap, takeBack, skip };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const keys = keysRef.current;
      // A button reached with Tab keeps its own Space and Enter, so Save and Cancel work from the keyboard.
      if (keyBelongsToTarget(event.target, event.key)) return;
      const action =
        event.key === " " || event.key === "Enter"
          ? keys.tap
          : event.key === "Backspace"
            ? keys.takeBack
            : event.key === "ArrowLeft"
              ? () => keys.skip(-SKIP_SECONDS)
              : event.key === "ArrowRight"
                ? () => keys.skip(SKIP_SECONDS)
                : null;
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) action();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  useEffect(() => {
    if (next === null) return;
    listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
  }, [next]);

  const iconButton =
    "grid h-10 w-10 place-items-center rounded-full bg-surface-container-high text-chrome-neutral-200 transition-colors duration-200 ease-out hover:bg-surface-container-highest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40";

  return (
    <LyricsDialog
      title={getString("lyrics_sync_title")}
      titleId="lyrics-sync-title"
      onClose={onClose}
      footer={
        <>
          <Button variant="tonal" onClick={onClose} className="focus-visible:ring-2 focus-visible:ring-primary">
            {getString("cancel")}
          </Button>
          <Button
            disabled={!lrc}
            onClick={() => {
              if (!lrc) return;
              onSave(lrc);
              onClose();
            }}
            className="focus-visible:ring-2 focus-visible:ring-primary"
          >
            {getString("save")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-xs text-chrome-neutral-400">{getString("lyrics_sync_hint")}</p>
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={() => skip(-SKIP_SECONDS)} aria-label={getString("lyrics_sync_back")} title={getString("lyrics_sync_back")} className={iconButton}>
          <Rewind size={18} />
        </button>
        <button type="button" onClick={() => skip(SKIP_SECONDS)} aria-label={getString("lyrics_sync_forward")} title={getString("lyrics_sync_forward")} className={iconButton}>
          <FastForward size={18} />
        </button>
        <span className="flex-1 text-center font-mono text-sm tabular-nums text-chrome-neutral-300">{lrcTime(position)}</span>
        <button type="button" onClick={takeBack} disabled={next === 0} aria-label={getString("lyrics_sync_undo")} title={getString("lyrics_sync_undo")} className={iconButton}>
          <Undo2 size={18} />
        </button>
        <Button onClick={tap} disabled={next === null} className="focus-visible:ring-2 focus-visible:ring-primary">
          {getString("lyrics_sync_next")}
        </Button>
      </div>
      <ol ref={listRef} className="flex flex-col gap-0.5">
        {sync.lines.map((line, index) => {
          const time = sync.stamps[index] ?? null;
          const isNext = index === next;
          return (
            <li
              key={index}
              aria-current={isNext ? "step" : undefined}
              className={`flex items-baseline gap-3 rounded-lg px-3 py-1.5 text-sm ${
                isNext ? "bg-surface-container-high text-chrome-neutral-100" : time === null ? "text-chrome-neutral-400" : "text-chrome-neutral-200"
              }`}
            >
              <span className={`w-16 shrink-0 font-mono text-xs tabular-nums ${isNext ? "text-primary" : "text-chrome-neutral-500"}`}>
                {time === null ? "--:--.--" : lrcTime(time)}
              </span>
              <span dir="auto" className="min-w-0 flex-1">
                {line}
              </span>
            </li>
          );
        })}
      </ol>
    </LyricsDialog>
  );
}
