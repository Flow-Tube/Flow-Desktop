import { useMemo } from "react";

import type { TitlesRecap } from "../../../lib/api/titles";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { periodLabel as labelOf, scopeOf, shortMonthLabel } from "../../../lib/recap/recapFormat";
import { titlesSceneMs } from "../../../lib/recap/storyClock";
import { useTitlesStoryTints } from "../../../lib/recap/storyTint";
import { titlesSceneArt, titlesScenes, titlesSceneStage, titlesStrip, type TitlesScene } from "../../../lib/recap/titlesStoryPages";
import { useTitlesPoster } from "../../../lib/recap/useRecapPoster";
import { StoryShell } from "./StoryShell";
import { TitlesStoryContent } from "./TitlesStoryContent";

/** What each scene is called on its bar. */
const SCENE_NAMES: Record<TitlesScene, StringKey> = {
  opening: "titles_story_opening",
  feature: "titles_story_feature",
  binge: "titles_recap_binge",
  genres: "titles_story_genres",
  starring: "titles_story_starring",
  studios: "titles_story_studios",
  showtimes: "titles_story_showtimes",
  anime: "titles_story_anime",
  animeTop: "titles_story_anime_top",
  days: "titles_story_days",
  scenes: "titles_story_scenes",
  encore: "titles_story_encore",
  critics: "titles_story_critics",
  wrap: "titles_story_wrap",
};

interface TitlesStoryProps {
  recap: TitlesRecap;
  period: string;
  onClose: () => void;
}

/** The Movies & TV recap as a story, scene by scene. */
export function TitlesStory({ recap, period, onClose }: TitlesStoryProps) {
  const scenes = useMemo(() => titlesScenes(recap), [recap]);
  const durations = useMemo(() => scenes.map(titlesSceneMs), [scenes]);
  const names = useMemo(() => scenes.map((scene) => getString(SCENE_NAMES[scene])), [scenes]);
  const tints = useTitlesStoryTints(scenes, recap);
  const strip = useMemo(() => titlesStrip(recap), [recap]);
  const periodLabel = labelOf(period);
  // Made on opening, so the last scene has its card ready by the time it arrives.
  const poster = useTitlesPoster(recap, period, periodLabel, tints[tints.length - 1]!);
  return (
    <StoryShell
      label={getString("titles_recap_tab")}
      durations={durations}
      tints={tints}
      names={names}
      scene={(page) => ({
        stage: titlesSceneStage(scenes[page]!),
        art: titlesSceneArt(scenes[page]!, recap),
        strip: scenes[page] === "opening" ? strip : undefined,
      })}
      line={{ counter: "recap_story_hud_scene", brand: getString("recap_story_brand_cinema"), when: scopeOf(period) === "month" ? shortMonthLabel(period) : periodLabel }}
      onClose={onClose}
    >
      {(page) => <TitlesStoryContent scene={scenes[page]!} recap={recap} period={period} periodLabel={periodLabel} poster={poster} />}
    </StoryShell>
  );
}
