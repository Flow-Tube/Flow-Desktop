import type { RankedItem } from "../../../lib/api/recap";
import type { TitlesMoment, TitlesRanked, TitlesRecap } from "../../../lib/api/titles";
import { joinIsolated } from "../../../lib/direction";
import { APP_LOCALE, getPlural, getString } from "../../../lib/i18n/index";
import { dateLabel, dayLabel, deltaLabel, hourLabel, scopeOf, shortMonthLabel, spentTimeLabel } from "../../../lib/recap/recapFormat";
import type { TitlesScene } from "../../../lib/recap/titlesStoryPages";
import { CalendarChart } from "../charts/CalendarChart";
import { ClockChart } from "../charts/ClockChart";
import { Artwork, Portrait } from "./StoryArtwork";
import { Body, Column, Figure, Headline, Label, Reveal, Rule, Split, StoryChip, StoryTile } from "./StoryType";

const LIST = 5;
const BILLING = 6;
const MINUTE_MS = 60_000;

const asItem = (row: TitlesRanked): RankedItem => ({
  id: row.id || row.name,
  name: row.name,
  count: row.count,
  durationMs: 0,
  detail: "",
  imageUrl: row.image ?? "",
  kind: "OTHER",
});

/** Out of 10 as stored, shown as the stars the title pages use. */
const stars = (outOfTen: number) =>
  getString("titles_recap_stars", (outOfTen / 2).toLocaleString(APP_LOCALE, { maximumFractionDigits: 1 }));

const episodeLabel = (moment: TitlesMoment) =>
  moment.season !== null && moment.episode !== null ? getString("titles_recap_episode", moment.season, moment.episode) : "";

function Poster({ row, className }: { row: TitlesRanked; className: string }) {
  return <Artwork url={row.image ?? ""} className={`aspect-[2/3] rounded-xl ${className}`} />;
}

function Opening({ recap, periodLabel }: { recap: TitlesRecap; periodLabel: string }) {
  const { activity, previousTotalMs } = recap;
  return (
    <Column centered>
      <Label delay={140}>{getString("titles_story_opening")}</Label>
      <Headline delay={200}>{getString("titles_story_intro", periodLabel)}</Headline>
      <Figure delay={320} size="hero">{spentTimeLabel(activity.totalMs)}</Figure>
      {previousTotalMs !== null && previousTotalMs > 0 && (
        <Reveal delay={480} className="story-figure story-size-m text-primary">
          {deltaLabel(activity.totalMs, previousTotalMs)}
        </Reveal>
      )}
      <div className="mt-2 flex flex-wrap justify-center gap-4">
        {recap.movies > 0 && <StoryTile delay={640} value={recap.movies} label={getString("titles_recap_movies")} />}
        {recap.episodes > 0 && <StoryTile delay={710} value={recap.episodes} label={getString("titles_recap_episodes")} />}
        {recap.shows > 0 && <StoryTile delay={780} value={recap.shows} label={getString("titles_recap_shows")} />}
      </div>
    </Column>
  );
}

function Feature({ feature }: { feature: NonNullable<TitlesRecap["feature"]> }) {
  const { title, plays, director } = feature;
  return (
    <Split>
      <Reveal delay={160}>
        <Poster row={title} className="block w-[min(30vmin,17rem)]" />
      </Reveal>
      <Column>
        <Label delay={140}>{getString("titles_story_feature")}</Label>
        <Headline delay={220} size="xl" name>
          <span className="story-serif">{title.name}</span>
        </Headline>
        {director && <Body delay={320}>{getString("titles_story_directed", director)}</Body>}
        <Rule delay={400} className="w-full max-w-lg" />
        <div className="flex flex-wrap gap-4">
          <StoryTile delay={480} value={getPlural("titles_recap_times", plays)} label={getString("titles_recap_top_titles")} strong />
          <StoryTile delay={550} value={spentTimeLabel(title.count * MINUTE_MS)} label={getString("titles_recap_time")} />
        </div>
      </Column>
    </Split>
  );
}

function Binge({ binge }: { binge: NonNullable<TitlesRecap["binge"]> }) {
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("titles_recap_binge")}</Label>
        <Figure delay={220} size="hero">{getPlural("titles_story_episodes", binge.episodes)}</Figure>
        <Headline delay={320} name>
          <span className="story-serif">{binge.show.name}</span>
        </Headline>
        <Body delay={420}>{getString("titles_story_binge_day", dayLabel(binge.day))}</Body>
      </Column>
      <Reveal delay={260} className="justify-self-center">
        <Poster row={binge.show} className="block w-[min(30vmin,17rem)]" />
      </Reveal>
    </Split>
  );
}

/** A ranked list of names, numbered like a programme. */
function Programme({ rows, value, start }: { rows: TitlesRanked[]; value: (row: TitlesRanked) => string; start: number }) {
  return (
    <ol className="flex w-full max-w-3xl flex-col gap-3.5">
      {rows.slice(0, LIST).map((row, index) => (
        <li key={row.id || row.name} className="flex flex-col gap-3.5">
          <Rule delay={start + index * 90} />
          <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-baseline gap-4">
            <Label delay={start + 40 + index * 90}>{String(index + 1).padStart(2, "0")}</Label>
            <Headline delay={start + 60 + index * 90} size={index === 0 ? "l" : "m"} name>
              {row.name}
            </Headline>
            <Label delay={start + 100 + index * 90}>{value(row)}</Label>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Genres({ recap }: { recap: TitlesRecap }) {
  return (
    <Column>
      <Label delay={140}>{getString("titles_story_genres")}</Label>
      <Programme rows={recap.genres} value={(row) => getPlural("titles_recap_titles", row.count)} start={260} />
    </Column>
  );
}

/** The billing block: actors as a poster lists them, then who directed and created. */
function Starring({ recap }: { recap: TitlesRecap }) {
  return (
    <Column centered>
      <Label delay={140}>{getString("titles_story_starring")}</Label>
      <ul className="flex max-w-5xl flex-wrap justify-center gap-6">
        {recap.actors.slice(0, BILLING).map((actor, index) => (
          <li key={actor.id} className="w-32">
            <Reveal delay={260 + index * 70}>
              <span className="flex flex-col items-center gap-2">
                <Portrait item={asItem(actor)} className="h-24 w-24 text-3xl" />
                <span dir="auto" className="story-headline line-clamp-2 w-full text-center text-2xl text-on-surface">{actor.name}</span>
              </span>
            </Reveal>
          </li>
        ))}
      </ul>
      {recap.directors.length > 0 && (
        <>
          <Rule delay={720} className="w-full max-w-xl" />
          <Label delay={780}>{getString("titles_story_directors")}</Label>
          <Body delay={840}>{joinIsolated(recap.directors.slice(0, 3).map((director) => director.name), " · ")}</Body>
        </>
      )}
    </Column>
  );
}

function Studios({ recap }: { recap: TitlesRecap }) {
  return (
    <Column centered>
      <Label delay={140}>{getString("titles_story_studios")}</Label>
      <Rule delay={240} className="w-full max-w-xl" />
      <ul className="flex max-w-5xl flex-wrap items-center justify-center gap-4">
        {recap.studios.slice(0, LIST).map((studio, index) => (
          <li key={studio.id}>
            <StoryChip delay={320 + index * 80} strong={index === 0}>
              {studio.name}
            </StoryChip>
          </li>
        ))}
      </ul>
    </Column>
  );
}

function Showtimes({ recap }: { recap: TitlesRecap }) {
  const { hourCounts } = recap.activity;
  const peak = hourCounts.indexOf(Math.max(...hourCounts));
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("titles_story_showtimes")}</Label>
        <Headline delay={200} size="xl">{hourLabel(peak)}</Headline>
        <Body delay={290}>{getString("titles_story_showtimes_body")}</Body>
        <Rule delay={360} className="w-full max-w-md" />
      </Column>
      <div className="w-[min(54vmin,480px)] justify-self-center [&_svg]:max-w-none">
        <ClockChart hourCounts={hourCounts} ariaLabel={getString("recap_clock_subtitle")} sweep />
      </div>
    </Split>
  );
}

function Anime({ recap }: { recap: TitlesRecap }) {
  const anime = recap.anime!;
  const top = anime.titles[0];
  const share = recap.activity.totalMs > 0 ? anime.totalMs / recap.activity.totalMs : 0;
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("titles_story_anime")}</Label>
        <Figure delay={220} size="hero">{spentTimeLabel(anime.totalMs)}</Figure>
        <Body delay={320}>
          {joinIsolated(
            [
              getPlural("titles_story_episodes", anime.episodes),
              getString("titles_story_anime_share", share.toLocaleString(APP_LOCALE, { style: "percent", maximumFractionDigits: 0 })),
            ],
            " · ",
          )}
        </Body>
        {top && (
          <>
            <Rule delay={400} className="w-full max-w-lg" />
            <Headline delay={460} name>{top.title.name}</Headline>
            {top.original && (
              <Reveal delay={540} className="text-2xl text-on-surface-variant">
                <span dir="auto">{top.original}</span>
              </Reveal>
            )}
          </>
        )}
      </Column>
      {top && (
        <Reveal delay={260} className="justify-self-center">
          <Poster row={top.title} className="story-cut block w-[min(30vmin,17rem)]" />
        </Reveal>
      )}
    </Split>
  );
}

function AnimeTop({ recap }: { recap: TitlesRecap }) {
  return (
    <Column>
      <Label delay={140}>{getString("titles_story_anime_top")}</Label>
      <Rule delay={220} className="w-full" />
      <div className="flex w-full justify-center gap-5">
        {recap.anime!.titles.slice(0, 3).map(({ title, original }, index) => (
          <Reveal key={title.id} delay={320 + index * 110}>
            <span className="story-cut flex h-full w-[min(26vh,14rem)] flex-col gap-3 bg-surface-container-high p-5 text-start">
              <Poster row={title} className="block w-full" />
              <span className="story-label text-on-surface-variant">{String(index + 1).padStart(2, "0")}</span>
              <span dir="auto" className="story-headline story-size-m line-clamp-2 text-on-surface">{title.name}</span>
              {original && (
                <span dir="auto" className="truncate text-on-surface-variant">
                  {original}
                </span>
              )}
              <span className="story-label text-primary">{getPlural("titles_story_episodes", title.count)}</span>
            </span>
          </Reveal>
        ))}
      </div>
    </Column>
  );
}

function Days({ recap, period }: { recap: TitlesRecap; period: string }) {
  const { activity, busiestMonth } = recap;
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("titles_story_days")}</Label>
        <Figure delay={220}>{getPlural("recap_days", activity.longestStreak)}</Figure>
        <Label delay={300}>{getString("recap_story_streak")}</Label>
        {activity.busiestDay && (
          <Body delay={340}>{getString("recap_story_streak_body", dayLabel(activity.busiestDay[0]), spentTimeLabel(activity.busiestDay[1]))}</Body>
        )}
        {scopeOf(period) !== "month" && busiestMonth && (
          <>
            <Rule delay={400} className="w-full max-w-lg" />
            <Label delay={440}>{getString("titles_recap_busiest_month")}</Label>
            <Headline delay={480}>{shortMonthLabel(busiestMonth[0])}</Headline>
          </>
        )}
      </Column>
      {scopeOf(period) === "month" && (
        <Reveal delay={400} className="w-[min(46vmin,360px)] justify-self-center">
          <CalendarChart month={period} dayMs={activity.dayMs} ariaLabel={getString("recap_calendar_title")} />
        </Reveal>
      )}
    </Split>
  );
}

function Moment({ moment, label, delay }: { moment: TitlesMoment; label: string; delay: number }) {
  return (
    <div className="flex items-center gap-5">
      <Reveal delay={delay}>
        <Poster row={moment.title} className="block w-[min(16vmin,8rem)]" />
      </Reveal>
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label delay={delay + 40}>{label}</Label>
        <Headline delay={delay + 80} size="m" name>
          <span className="story-serif">{moment.title.name}</span>
        </Headline>
        <Body delay={delay + 120}>{joinIsolated([episodeLabel(moment), dateLabel(moment.at)].filter(Boolean), " · ")}</Body>
      </div>
    </div>
  );
}

function Scenes({ recap }: { recap: TitlesRecap }) {
  return (
    <Column>
      <Label delay={140}>{getString("titles_story_scenes")}</Label>
      <Rule delay={220} className="w-full" />
      <div className="grid w-full gap-8 md:grid-cols-2">
        <Moment moment={recap.first!} label={getString("titles_recap_first")} delay={300} />
        <Moment moment={recap.last!} label={getString("titles_recap_last")} delay={460} />
      </div>
    </Column>
  );
}

function Encore({ recap }: { recap: TitlesRecap }) {
  return (
    <Column>
      <Label delay={140}>{getString("titles_story_encore")}</Label>
      {recap.rewatched.length > 0 && (
        <>
          <Label delay={220}>{getString("titles_recap_rewatched")}</Label>
          <Programme rows={recap.rewatched} value={(row) => `×${row.count}`} start={280} />
        </>
      )}
      {recap.finished.length > 0 && (
        <>
          <Label delay={700}>{getString("titles_recap_finished")}</Label>
          <ul className="flex flex-wrap gap-3">
            {recap.finished.slice(0, LIST).map((show, index) => (
              <li key={show.id}>
                <StoryChip delay={760 + index * 70}>{show.name}</StoryChip>
              </li>
            ))}
          </ul>
        </>
      )}
    </Column>
  );
}

function Critics({ recap }: { recap: TitlesRecap }) {
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("titles_story_critics")}</Label>
        {recap.averageRating !== null && <Figure delay={220}>{stars(recap.averageRating)}</Figure>}
        <Label delay={300}>{joinIsolated([getString("titles_recap_average"), getPlural("titles_recap_rated", recap.rated)], " · ")}</Label>
      </Column>
      {recap.differed.length > 0 && (
        <div className="flex w-[min(38rem,46vw)] flex-col gap-3.5">
          <Label delay={300}>{getString("titles_recap_differed")}</Label>
          {recap.differed.map(({ title, yours, tmdb }, index) => (
            <div key={title.id} className="flex flex-col gap-3.5">
              <Rule delay={360 + index * 90} />
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-5">
                <Headline delay={400 + index * 90} size="m" name>{title.name}</Headline>
                <Reveal delay={440 + index * 90} className="story-figure story-size-m text-primary">{stars(yours)}</Reveal>
                <Label delay={460 + index * 90}>{getString("titles_recap_differed_detail", stars(tmdb))}</Label>
              </div>
            </div>
          ))}
        </div>
      )}
    </Split>
  );
}

function Wrap({ periodLabel }: { periodLabel: string }) {
  return (
    <Column centered>
      <Label delay={140}>{periodLabel}</Label>
      <Headline delay={200} size="hero">{getString("titles_story_wrap")}</Headline>
    </Column>
  );
}

interface TitlesStoryContentProps {
  scene: TitlesScene;
  recap: TitlesRecap;
  period: string;
  periodLabel: string;
}

export function TitlesStoryContent({ scene, recap, period, periodLabel }: TitlesStoryContentProps) {
  switch (scene) {
    case "opening":
      return <Opening recap={recap} periodLabel={periodLabel} />;
    case "feature":
      return <Feature feature={recap.feature!} />;
    case "binge":
      return <Binge binge={recap.binge!} />;
    case "genres":
      return <Genres recap={recap} />;
    case "starring":
      return <Starring recap={recap} />;
    case "studios":
      return <Studios recap={recap} />;
    case "showtimes":
      return <Showtimes recap={recap} />;
    case "anime":
      return <Anime recap={recap} />;
    case "animeTop":
      return <AnimeTop recap={recap} />;
    case "days":
      return <Days recap={recap} period={period} />;
    case "scenes":
      return <Scenes recap={recap} />;
    case "encore":
      return <Encore recap={recap} />;
    case "critics":
      return <Critics recap={recap} />;
    case "wrap":
      return <Wrap periodLabel={periodLabel} />;
  }
}
