import { BookOpen } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import type { RankedItem } from "../../lib/api/recap";
import type { TitlesMoment, TitlesRanked, TitlesRecap } from "../../lib/api/titles";
import { APP_LOCALE, getPlural, getString } from "../../lib/i18n/index";
import { dateLabel, dayLabel, deltaLabel, scopeOf, shortMonthLabel, spentTimeLabel } from "../../lib/recap/recapFormat";
import { titleIdPath } from "../../lib/titles/paths";
import { Button } from "../ui/Button";
import { Figure, RecapCard } from "./RecapCard";
import { RankRows } from "./RankRows";
import { CalendarCard, ClockCard, TimeCard, WeekdayCard } from "./RecapOverviewCards";
import { TitlesStory } from "./story/TitlesStory";

const THIRD = "col-span-12 md:col-span-6 lg:col-span-4";

/** Where a row opens: a title, a person, a studio or a network; a genre opens nothing. */
function rowPath(id: string): string | null {
  const [kind, tmdb] = id.split(":");
  if (kind === "person") return `/titles/person/${tmdb}`;
  if (kind === "company" || kind === "network") return `/titles/${kind}/${tmdb}`;
  return titleIdPath(id);
}

function asRow(row: TitlesRanked, detail = ""): RankedItem {
  return { id: row.id || row.name, name: row.name, count: row.count, durationMs: 0, detail, imageUrl: row.image ?? "", kind: "OTHER" };
}

/** Out of 10 as stored, shown as the stars the title pages use. */
const stars = (outOfTen: number) =>
  getString("titles_recap_stars", (outOfTen / 2).toLocaleString(APP_LOCALE, { maximumFractionDigits: 1 }));

function episodeLabel(moment: TitlesMoment): string {
  return moment.season !== null && moment.episode !== null
    ? getString("titles_recap_episode", moment.season, moment.episode)
    : "";
}

function Ranking({
  title,
  rows,
  value,
  portraits = false,
  images = true,
  detail,
}: {
  title: string;
  rows: TitlesRanked[];
  value: (row: TitlesRanked) => string;
  portraits?: boolean;
  images?: boolean;
  detail?: (row: TitlesRanked) => string;
}) {
  const navigate = useNavigate();
  if (rows.length === 0) return null;
  const byId = new Map(rows.map((row) => [row.id || row.name, row]));
  return (
    <RecapCard span={THIRD} title={title}>
      <RankRows
        items={rows.map((row) => asRow(row, detail?.(row)))}
        value={(item) => value(byId.get(item.id)!)}
        portraits={portraits}
        images={images}
        canOpen={(item) => rowPath(item.id) !== null}
        onOpen={(item) => {
          const path = rowPath(item.id);
          if (path) navigate(path);
        }}
      />
    </RecapCard>
  );
}

function OverviewCard({ recap, period, action }: { recap: TitlesRecap; period: string; action?: ReactNode }) {
  const { activity, previousTotalMs } = recap;
  // Watched anywhere, not only in Flow, so the card says time watching.
  const change = previousTotalMs ? deltaLabel(activity.totalMs, previousTotalMs) : getString("titles_recap_time");
  return (
    <RecapCard span="col-span-12" title={getString("titles_recap_time")}>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <Figure emphasized value={spentTimeLabel(activity.totalMs)} label={change} />
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <Figure value={String(recap.movies)} label={getString("titles_recap_movies")} />
          <Figure value={String(recap.episodes)} label={getString("titles_recap_episodes")} />
          <Figure value={String(recap.shows)} label={getString("titles_recap_shows")} />
          <Figure value={String(activity.activeDays)} label={getString("recap_active_days")} />
          {recap.busiestMonth && scopeOf(period) !== "month" && (
            <Figure value={shortMonthLabel(recap.busiestMonth[0])} label={getString("titles_recap_busiest_month")} />
          )}
        </div>
        {action}
      </div>
    </RecapCard>
  );
}

function MomentRow({ label, moment }: { label: string; moment: TitlesMoment }) {
  const episode = episodeLabel(moment);
  return (
    <div className="min-w-0">
      <div className="text-sm text-on-surface-variant">{label}</div>
      <div dir="auto" className="truncate text-sm font-medium text-on-surface">{moment.title.name}</div>
      <div className="text-xs text-on-surface-variant">{episode ? `${episode} · ${dateLabel(moment.at)}` : dateLabel(moment.at)}</div>
    </div>
  );
}

/** The first and last watch of the period, and the most episodes of one show in a day. */
function MomentsCard({ recap }: { recap: TitlesRecap }) {
  const { first, last, binge } = recap;
  if (!first || !last) return null;
  return (
    <RecapCard span="col-span-12 lg:col-span-4" title={getString("titles_recap_moments")}>
      <div className="flex flex-col gap-4">
        <MomentRow label={getString("titles_recap_first")} moment={first} />
        {last.at !== first.at && <MomentRow label={getString("titles_recap_last")} moment={last} />}
        {binge && (
          <div className="min-w-0">
            <div className="text-sm text-on-surface-variant">{getString("titles_recap_binge")}</div>
            <div dir="auto" className="truncate text-sm font-medium text-on-surface">{binge.show.name}</div>
            <div className="text-xs text-on-surface-variant">
              {getPlural("titles_recap_binge_detail", binge.episodes, dayLabel(binge.day))}
            </div>
          </div>
        )}
      </div>
    </RecapCard>
  );
}

function RatingsCards({ recap }: { recap: TitlesRecap }) {
  if (recap.averageRating === null) return null;
  const tmdbOf = new Map(recap.differed.map((d) => [d.title.id, d.tmdb]));
  return (
    <>
      <RecapCard span={THIRD} title={getString("titles_recap_ratings")} subtitle={getPlural("titles_recap_rated", recap.rated)}>
        <Figure emphasized value={stars(recap.averageRating)} label={getString("titles_recap_average")} />
      </RecapCard>
      <Ranking title={getString("titles_recap_top_rated")} rows={recap.topRated} value={(row) => stars(row.value ?? 0)} />
      <Ranking
        title={getString("titles_recap_differed")}
        rows={recap.differed.map((d) => ({ ...d.title, value: d.yours }))}
        value={(row) => stars(row.value ?? 0)}
        detail={(row) => getString("titles_recap_differed_detail", stars(tmdbOf.get(row.id) ?? 0))}
      />
    </>
  );
}

/** Movies & TV for one period, drawn with Recap's own cards. */
export function TitlesRecapCards({ recap, period }: { recap: TitlesRecap; period: string }) {
  const { activity } = recap;
  const [storyOpen, setStoryOpen] = useState(false);
  const titles = (row: TitlesRanked) => getPlural("titles_recap_titles", row.count);
  return (
    <>
      <OverviewCard
        recap={recap}
        period={period}
        action={
          scopeOf(period) !== "all" && (
            <Button variant="primary" size="md" onClick={() => setStoryOpen(true)}>
              <BookOpen size={16} />
              {getString("recap_play_story")}
            </Button>
          )
        }
      />
      {storyOpen && <TitlesStory recap={recap} period={period} onClose={() => setStoryOpen(false)} />}
      <TimeCard period={period} activity={activity} span="col-span-12 lg:col-span-8" />
      <MomentsCard recap={recap} />
      <ClockCard activity={activity} />
      {scopeOf(period) === "month" && <CalendarCard month={period} activity={activity} />}
      <WeekdayCard activity={activity} />
      <Ranking
        title={getString("titles_recap_top_titles")}
        rows={recap.topTitles}
        value={(row) => spentTimeLabel(row.count * 60_000)}
      />
      <Ranking title={getString("titles_recap_genres")} rows={recap.genres} value={titles} images={false} />
      <Ranking title={getString("titles_recap_actors")} rows={recap.actors} value={titles} portraits />
      <Ranking title={getString("titles_recap_directors")} rows={recap.directors} value={titles} portraits />
      <Ranking title={getString("titles_recap_studios")} rows={recap.studios} value={titles} images={false} />
      <Ranking title={getString("titles_recap_rewatched")} rows={recap.rewatched} value={(row) => getPlural("titles_recap_times", row.count)} />
      <Ranking title={getString("titles_recap_finished")} rows={recap.finished} value={() => ""} />
      <RatingsCards recap={recap} />
    </>
  );
}
