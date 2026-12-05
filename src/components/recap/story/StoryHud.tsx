import { Pause, Play, RotateCcw, X } from "lucide-react";
import type { CSSProperties, RefObject } from "react";

import { APP_LOCALE, getString } from "../../../lib/i18n/index";
import { IconButton } from "../../ui/IconButton";

export const STORY_CONTROL = "hover:bg-[var(--story-raised)] focus-visible:ring-2 focus-visible:ring-primary";
/**
 * The clock writes `transform` on the bar as the page runs. Tailwind's `scale-x-*` sets the separate
 * `scale` property, which multiplies with it, so a class here would hold the bar at zero for good.
 */
const EMPTY_BAR: CSSProperties = { transform: "scaleX(0)" };

/** What the frame's line says: the counter's wording, whose story it is, and its period. */
export interface StoryHudLine {
  counter: "recap_story_hud_page" | "recap_story_hud_scene";
  brand: string;
  when: string;
}

interface StoryHudProps {
  /** What each page is called on its bar. */
  names: string[];
  line: StoryHudLine;
  page: number;
  paused: boolean;
  finished: boolean;
  progressBar: RefObject<HTMLDivElement | null>;
  onPage: (page: number) => void;
  onPlayback: () => void;
  onClose: () => void;
}

/**
 * The story's frame: a thin bar per page, named on hover, the line that says which recap is playing
 * and where, and the playback and close buttons. It stays above the gate between pages.
 */
export function StoryHud({ names, line, page, paused, finished, progressBar, onPage, onPlayback, onClose }: StoryHudProps) {
  const twoDigits = new Intl.NumberFormat(APP_LOCALE, { minimumIntegerDigits: 2 });
  const counter = getString(line.counter, twoDigits.format(page + 1), twoDigits.format(names.length));
  const playbackLabel = getString(finished ? "recap_story_replay" : paused ? "recap_story_play" : "recap_story_pause");
  return (
    <>
      <div className="relative z-20 flex gap-1.5 px-5 pt-2">
        {names.map((name, index) => (
          <button
            key={index}
            type="button"
            aria-label={getString("recap_story_page", index + 1, names.length)}
            aria-current={index === page ? "step" : undefined}
            title={`${twoDigits.format(index + 1)} · ${name}`}
            onClick={() => onPage(index)}
            className="group/segment flex h-4 flex-1 items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="block h-0.5 w-full overflow-hidden bg-[color-mix(in_srgb,var(--color-on-surface)_22%,transparent)] transition-[height] duration-200 ease-out group-hover/segment:h-1">
              {index < page && <span className="block h-full w-full bg-on-surface" />}
              {index === page && <div ref={progressBar} className="h-full w-full origin-left bg-on-surface rtl:origin-right" style={EMPTY_BAR} />}
            </span>
          </button>
        ))}
      </div>
      <div className="relative z-20 flex items-center justify-between px-3 py-1">
        <p aria-hidden="true" className="story-label flex flex-wrap items-center gap-x-2 px-2 text-on-surface-variant">
          <bdi>{counter}</bdi>
          <span>·</span>
          <bdi>{line.brand}</bdi>
          <span>·</span>
          <bdi>{line.when}</bdi>
          {paused && !finished && <span className="ms-2 rounded-sm bg-on-surface px-1.5 text-[var(--story-base)]">{getString("recap_story_paused")}</span>}
        </p>
        <div className="flex items-center gap-1">
          <IconButton aria-label={playbackLabel} title={playbackLabel} className={STORY_CONTROL} onClick={onPlayback}>
            {finished ? <RotateCcw className="h-5 w-5" /> : paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
          </IconButton>
          <IconButton aria-label={getString("close")} title={getString("close")} className={STORY_CONTROL} onClick={onClose}>
            <X className="h-5 w-5" />
          </IconButton>
        </div>
      </div>
    </>
  );
}

/** Four registration marks in the window's corners. */
export function StoryMarks() {
  return (
    <div className="story-marks" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
