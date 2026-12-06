import { useMemo } from "react";

import type { RecapSummary } from "../../../lib/api/recap";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { periodLabel as labelOf, scopeOf, shortMonthLabel } from "../../../lib/recap/recapFormat";
import { storyPageMs } from "../../../lib/recap/storyClock";
import { storyPages, type StoryPage } from "../../../lib/recap/storyPages";
import { storyStage } from "../../../lib/recap/storyStage";
import { useStoryTints } from "../../../lib/recap/storyTint";
import { useRecapPoster } from "../../../lib/recap/useRecapPoster";
import { StoryPageContent } from "./StoryPageContent";
import { StoryShell } from "./StoryShell";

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

interface RecapStoryProps {
  summary: RecapSummary;
  period: string;
  onClose: () => void;
}

/** The Video and Music recap as a story, ending on its share card. */
export function RecapStory({ summary, period, onClose }: RecapStoryProps) {
  const pages = useMemo(() => storyPages(summary), [summary]);
  const durations = useMemo(() => pages.map((item) => storyPageMs(item.kind)), [pages]);
  const names = useMemo(() => pages.map((item) => getString(PAGE_NAMES[item.kind])), [pages]);
  const tints = useStoryTints(pages, summary);
  const periodLabel = labelOf(period);
  // Made on opening, so the last page has its card ready by the time it arrives.
  const poster = useRecapPoster(summary, period, periodLabel, tints[tints.length - 1]!);
  return (
    <StoryShell
      label={getString("recap_title")}
      durations={durations}
      tints={tints}
      names={names}
      scene={(page) => ({ stage: storyStage(pages[page]!.kind) })}
      line={{ counter: "recap_story_hud_page", brand: getString("recap_title"), when: scopeOf(period) === "month" ? shortMonthLabel(period) : periodLabel }}
      onClose={onClose}
    >
      {(page) => <StoryPageContent page={pages[page]!} summary={summary} period={period} periodLabel={periodLabel} poster={poster} />}
    </StoryShell>
  );
}
