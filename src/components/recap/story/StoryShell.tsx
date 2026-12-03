import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { getString } from "../../../lib/i18n/index";
import type { StoryStageKind } from "../../../lib/recap/storyStage";
import { useStoryAutoplay } from "../../../lib/recap/useStoryAutoplay";
import { useStoryTurn } from "../../../lib/recap/useStoryTurn";
import { IconButton } from "../../ui/IconButton";
import { StoryGate } from "./StoryGate";
import { STORY_CONTROL, StoryHud, StoryMarks, type StoryHudLine } from "./StoryHud";
import { StoryStage } from "./stages/StoryStage";

/** A press longer than this was holding the page, not asking to step. */
const HOLD_MS = 250;
const PREVIOUS_ZONE = 0.3;

/** What a story page stands on: its stage and, for the cinema, the artwork it is lit by and its filmstrip. */
export interface StoryScene {
  stage: StoryStageKind;
  art?: string | null;
  strip?: string[];
}

interface StoryShellProps {
  label: string;
  /** Per page: how long it runs, its colours, its name on the bar and what it stands on. */
  durations: number[];
  tints: CSSProperties[];
  names: string[];
  scene: (page: number) => StoryScene;
  line: StoryHudLine;
  onClose: () => void;
  children: (page: number) => ReactNode;
}

/**
 * A story that plays itself over the whole window: each page runs for a few seconds in its own
 * colours, and the last one waits with a way to start over. Space pauses, the arrow keys step and
 * Esc closes; holding the page pauses it and clicking its sides steps.
 */
export function StoryShell({ label, durations, tints, names, scene, line, onClose, children }: StoryShellProps) {
  const { page, paused, finished, running, setPaused, setHeld, goTo, replay, progressBar } = useStoryAutoplay(durations);
  const pressedAt = useRef<number | null>(null);
  const dialog = useRef<HTMLDivElement | null>(null);
  // The frame follows `page` at once; the stage and the words follow `shown`, behind the gate.
  const { shown, phase } = useStoryTurn(page);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => previousFocus?.focus?.();
  }, []);

  const togglePlayback = () => {
    if (finished) replay();
    else setPaused((value) => !value);
  };

  useEffect(() => {
    // Capture, so the player's own shortcuts don't also act on these keys under the story.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") goTo(page + 1);
      else if (event.key === "ArrowLeft") goTo(page - 1);
      else if (event.key === " " && !(event.target instanceof HTMLButtonElement)) togglePlayback();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  });

  const press = (event: PointerEvent<HTMLDivElement>) => {
    // A button on the page, such as saving the card, does its own thing without stepping the story.
    if (event.button !== 0 || (event.target as Element).closest("button, a")) return;
    pressedAt.current = Date.now();
    setHeld(true);
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    setHeld(false);
    const startedAt = pressedAt.current;
    pressedAt.current = null;
    if (startedAt === null || Date.now() - startedAt >= HOLD_MS) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    goTo((event.clientX - bounds.left) / bounds.width < PREVIOUS_ZONE ? page - 1 : page + 1);
  };
  const cancelHold = () => {
    pressedAt.current = null;
    setHeld(false);
  };

  const { stage, art, strip } = scene(shown);
  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      style={tints[shown]}
      data-paused={running ? undefined : ""}
      className="story-root fixed inset-0 z-[130] flex flex-col overflow-hidden outline-none"
    >
      <StoryStage stage={stage} art={art} strip={strip} />
      <StoryGate phase={phase} />
      <StoryMarks />
      <div className="story-theme relative flex min-h-0 flex-1 flex-col">
        <StoryHud
          names={names}
          line={line}
          page={page}
          paused={paused}
          finished={finished}
          progressBar={progressBar}
          onPage={goTo}
          onPlayback={togglePlayback}
          onClose={onClose}
        />
        <div className="relative min-h-0 flex-1">
          <div
            className="flex h-full cursor-pointer select-none overflow-y-auto px-16 pb-8"
            onPointerDown={press}
            onPointerUp={release}
            onPointerLeave={cancelHold}
            onPointerCancel={cancelHold}
          >
            <div key={shown} className="story-turn m-auto w-full max-w-6xl">
              {children(shown)}
            </div>
          </div>
          {page > 0 && (
            <div className="absolute start-3 top-1/2 z-20 -translate-y-1/2">
              <IconButton aria-label={getString("recap_story_previous")} className={STORY_CONTROL} onClick={() => goTo(page - 1)}>
                <ChevronLeft className="h-5 w-5 rtl:-scale-x-100" />
              </IconButton>
            </div>
          )}
          {page < names.length - 1 && (
            <div className="absolute end-3 top-1/2 z-20 -translate-y-1/2">
              <IconButton aria-label={getString("recap_story_next")} className={STORY_CONTROL} onClick={() => goTo(page + 1)}>
                <ChevronRight className="h-5 w-5 rtl:-scale-x-100" />
              </IconButton>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
