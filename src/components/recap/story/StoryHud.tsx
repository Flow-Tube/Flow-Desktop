import { Pause, Play, RotateCcw, X } from "lucide-react";
import type { CSSProperties, RefObject } from "react";

import { APP_LOCALE, getString, type StringKey } from "../../../lib/i18n/index";
import { scopeOf, shortMonthLabel } from "../../../lib/recap/recapFormat";
import type { StoryPage } from "../../../lib/recap/storyPages";
import { IconButton } from "../../ui/IconButton";

export const STORY_CONTROL = "hover:bg-[var(--story-raised)] focus-visible:ring-2 focus-visible:ring-primary";
/**
 * The clock writes `transform` on the bar as the page runs. Tailwind's `scale-x-*` sets the separate
 * `scale` property, which multiplies with it, so a class here would hold the bar at zero for good.
 */
const EMPTY_BAR: CSSProperties = { transform: "scaleX(0)" };

/** What each page is called on its bar. */
const PAGE_NAMES: Record<StoryPage["kind"], StringKey> = {
  intro: "recap_total_time",
  topChannel: "recap_story_top_channel",
  onRepeat: "recap_story_repeat",
  topics: "recap_topics_title",
  searches: "recap_story_searches",
  topArtist: "recap_story_artist",
  songs: "recap_top_tracks",
  clock: "recap_story_clock",
  week: "recap_story_week",
  newToYou: "recap_story_new",
  formats: "recap_story_formats",
  kept: "recap_story_kept",
  passedOn: "recap_story_passed",
  sponsor: "recap_story_sponsor",
  standout: "recap_insights_title",
  summary: "recap_story_card",
};

interface StoryHudProps {
  pages: StoryPage[];
  page: number;
  period: string;
  periodLabel: string;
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
export function StoryHud({ pages, page, period, periodLabel, paused, finished, progressBar, onPage, onPlayback, onClose }: StoryHudProps) {
  const twoDigits = new Intl.NumberFormat(APP_LOCALE, { minimumIntegerDigits: 2 });
  const counter = getString("recap_story_hud_page", twoDigits.format(page + 1), twoDigits.format(pages.length));
  const when = scopeOf(period) === "month" ? shortMonthLabel(period) : periodLabel;
  const playbackLabel = getString(finished ? "recap_story_replay" : paused ? "recap_story_play" : "recap_story_pause");
  return (
    <>
      <div className="relative z-20 flex gap-1.5 px-5 pt-2">
        {pages.map((item, index) => (
          <button
            key={index}
            type="button"
            aria-label={getString("recap_story_page", index + 1, pages.length)}
            aria-current={index === page ? "step" : undefined}
            title={`${twoDigits.format(index + 1)} · ${getString(PAGE_NAMES[item.kind])}`}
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
          <bdi>{getString("recap_title")}</bdi>
          <span>·</span>
          <bdi>{when}</bdi>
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
