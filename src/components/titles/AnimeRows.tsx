import { useNavigate } from "react-router-dom";

import type { AnimeRowKey } from "../../lib/api/titles";
import { getString, type StringKey } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { useAnimeRows } from "../../lib/titles/useAnimeRows";
import { useBoolPref } from "../../lib/usePreference";
import type { PosterItem } from "./TitlePosterCard";
import { ShelfActionButton } from "../ui/ShelfActionButton";
import { TitleSectionHeading } from "./TitleSectionHeading";
import { TitleShelf } from "./TitleShelf";
import { TitlesLoading } from "./TitleStates";

const ROW_TITLES: Record<AnimeRowKey, StringKey> = {
  trending: "titles_anime_trending",
  season: "titles_anime_season",
  upcoming: "titles_anime_upcoming",
  popular: "titles_anime_popular",
  top: "titles_anime_top",
};

/**
 * The Anime section: AniList's rows, each title matched to TMDB. AniList is optional, so a failure
 * hides the section rather than taking the page with it.
 */
export function AnimeRows({ id, savedIds, idOf }: { id: string; savedIds: ReadonlySet<string>; idOf: (item: PosterItem) => string }) {
  const navigate = useNavigate();
  const [enabled] = useBoolPref(SETTINGS.TITLES_ANILIST, true);
  const { update, error } = useAnimeRows(enabled);
  if (!enabled || (error && !update)) return null;
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-8">
      <TitleSectionHeading
        title={getString("titles_anime")}
        credit={getString("titles_anime_attribution")}
        action={<ShelfActionButton label={getString("titles_anime_chart_open")} onClick={() => navigate("/titles/anime/season")} />}
      />
      {update ? (
        update.rows.map((row) => (
          <TitleShelf key={row.key} title={getString(ROW_TITLES[row.key])} items={row.items} savedIds={savedIds} idOf={idOf} lazy browsing />
        ))
      ) : (
        <TitlesLoading rows={2} />
      )}
      {update && !update.done ? <TitlesLoading rows={1} /> : null}
    </section>
  );
}
