import type { RankedItem, RecapSummary } from "../../../../lib/api/recap";
import { joinIsolated } from "../../../../lib/direction";
import { getPlural, getString } from "../../../../lib/i18n/index";
import { spentTimeLabel } from "../../../../lib/recap/recapFormat";
import { sponsorBlockCategoryLabel } from "../../../../lib/sponsorBlockCategories";
import { Artwork, Portrait } from "../StoryArtwork";
import { at, Body, Column, Figure, Headline, Label, Reveal, Rule, Split, StoryChip, StoryTile } from "../StoryType";

const TOPICS = 7;
const NEW_FACES = 8;
const SHORT_LIST = 3;
const SEARCHES = 4;
const SPONSOR_CATEGORIES = 4;

/** Thumbnail, name and count of a video or song in a short ranked list. */
function ItemRow({ item, delay, count }: { item: RankedItem; delay: number; count: string }) {
  return (
    <div className="flex flex-col gap-3">
      <Rule delay={delay} />
      <div className="flex items-center gap-4">
        <Reveal delay={delay + 40}>
          <Artwork url={item.imageUrl} className="aspect-video w-[clamp(3.5rem,9vmin,5.5rem)] rounded-lg" />
        </Reveal>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Reveal delay={delay + 60} className="text-lg font-semibold text-on-surface">
            <span dir="auto" className="block truncate">{item.name || getString("recap_unnamed_item")}</span>
          </Reveal>
          {item.detail && (
            <Label delay={delay + 80}>
              <span dir="auto" className="block truncate">{item.detail}</span>
            </Label>
          )}
        </div>
        <Reveal delay={delay + 100} className="story-figure story-size-m shrink-0 text-primary">
          {count}
        </Reveal>
      </div>
    </div>
  );
}

export function TopChannelPage({ channel, runnersUp }: { channel: RankedItem; runnersUp: RankedItem[] }) {
  return (
    <Split>
      <Reveal delay={160}>
        <Portrait item={channel} className="story-size-xl h-[min(36vmin,20rem)] w-[min(36vmin,20rem)]" />
      </Reveal>
      <Column>
        <Label delay={160}>{getString("recap_story_top_channel")}</Label>
        <Headline delay={220} size="xl" name>{channel.name}</Headline>
        <Label delay={360}>
          {joinIsolated([getPlural("recap_views_count", channel.count), spentTimeLabel(channel.durationMs)], " · ")}
        </Label>
        <Rule delay={440} className="w-full" />
        {runnersUp.length > 0 && (
          <ul className="flex flex-wrap gap-x-7 gap-y-4">
            {runnersUp.map((item, index) => (
              <li key={item.id}>
                <Reveal delay={560 + index * 80}>
                  <span className="flex items-center gap-3">
                    <Portrait item={item} className="h-12 w-12 text-xl" />
                    <span className="flex min-w-0 flex-col">
                      <span className="story-label text-on-surface-variant">{index + 2}</span>
                      <span dir="auto" className="max-w-40 truncate font-semibold text-on-surface">{item.name}</span>
                    </span>
                  </span>
                </Reveal>
              </li>
            ))}
          </ul>
        )}
      </Column>
    </Split>
  );
}

export function OnRepeatPage({ video, more }: { video: RankedItem; more: RankedItem[] }) {
  return (
    <Split>
      <Reveal delay={160}>
        <span className="relative block">
          <Artwork url={video.imageUrl} className="block aspect-video w-[min(46vmin,36rem)] rounded-2xl" />
        </span>
      </Reveal>
      <Column>
        <Label delay={160}>{getString("recap_story_repeat")}</Label>
        <Figure delay={300} size="xl">{`×${video.count}`}</Figure>
        <Headline delay={240} name>{video.name || getString("recap_unnamed_item")}</Headline>
        {video.detail && (
          <Label delay={420}>
            <span dir="auto">{video.detail}</span>
          </Label>
        )}
        {more.length > 0 && (
          <div className="mt-2 flex w-full flex-col gap-3">
            {more.map((item, index) => (
              <ItemRow key={item.id} item={item} delay={560 + index * 80} count={`×${item.count}`} />
            ))}
          </div>
        )}
      </Column>
    </Split>
  );
}

export function TopicsPage({ summary }: { summary: RecapSummary }) {
  const { topTopics, newTopics } = summary.video;
  return (
    <Column centered>
      <Label delay={140}>{getString("recap_story_topics")}</Label>
      <Rule delay={300} className="w-full max-w-xl" />
      <ul className="flex max-w-5xl flex-wrap items-center justify-center gap-3.5">
        {topTopics.slice(0, TOPICS).map((topic, index) => (
          <li key={topic.id}>
            <StoryChip delay={380 + index * 70} strong={index === 0}>
              {topic.name}
            </StoryChip>
          </li>
        ))}
      </ul>
      {newTopics.length > 0 && <Label delay={900}>{getString("recap_topics_new", newTopics.join(", "))}</Label>}
    </Column>
  );
}

export function NewToYouPage({ summary }: { summary: RecapSummary }) {
  const channels = summary.video.discoveredChannels;
  const artists = summary.music.discoveredArtists;
  const faces = [...channels, ...artists].slice(0, NEW_FACES);
  return (
    <Column centered>
      <Label delay={140}>{getString("recap_story_new")}</Label>
      {channels.length > 0 && <Headline delay={200}>{getPlural("recap_new_channels", channels.length)}</Headline>}
      {artists.length > 0 && <Headline delay={260}>{getPlural("recap_new_artists", artists.length)}</Headline>}
      <Rule delay={320} className="w-full max-w-xl" />
      <ul className="flex max-w-5xl flex-wrap justify-center gap-6">
        {faces.map((item, index) => (
          <li key={item.id} className="w-24">
            <Reveal delay={400 + index * 60}>
              <span className="flex flex-col items-center gap-2">
                <Portrait item={item} className="h-20 w-20 text-3xl" />
                <span dir="auto" className="w-full truncate text-center text-sm text-on-surface">{item.name}</span>
              </span>
            </Reveal>
          </li>
        ))}
      </ul>
    </Column>
  );
}

export function PassedOnPage({ summary }: { summary: RecapSummary }) {
  const { video, music } = summary;
  const skipped = video.skippedVideos.length > 0 ? video.skippedVideos : music.skippedTracks;
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("recap_story_passed")}</Label>
        <div className="flex flex-wrap gap-4">
          <StoryTile delay={360} value={video.dislikes.length} label={getString("recap_dislikes")} />
          <StoryTile delay={430} value={video.actions.NOT_INTERESTED ?? 0} label={getString("recap_not_interested")} />
        </div>
      </Column>
      {skipped.length > 0 && (
        <div className="flex w-[min(40rem,46vw)] flex-col gap-3">
          <Label delay={300}>{getString(video.skippedVideos.length > 0 ? "recap_skipped_videos" : "recap_skipped_tracks")}</Label>
          {skipped.slice(0, SHORT_LIST).map((item, index) => (
            <ItemRow key={item.id} item={item} delay={380 + index * 90} count={`×${item.count}`} />
          ))}
        </div>
      )}
    </Split>
  );
}

export function SponsorPage({ summary }: { summary: RecapSummary }) {
  const categories = Object.entries(summary.video.sponsorSkippedMs)
    .sort((a, b) => b[1] - a[1])
    .slice(0, SPONSOR_CATEGORIES);
  const most = categories[0]?.[1] ?? 0;
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("recap_story_sponsor")}</Label>
        <Figure delay={220} size="xl">{spentTimeLabel(summary.video.sponsorSavedMs)}</Figure>
        <Body delay={320}>{getString("recap_sponsor_label")}</Body>
      </Column>
      {categories.length > 0 && (
        <ul className="grid w-[min(36rem,44vw)] grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] items-center gap-x-5 gap-y-4">
          {categories.map(([category, ms], index) => (
            <li key={category} className="contents">
              <Label delay={380 + index * 80}>
                <span className="block truncate">{sponsorBlockCategoryLabel(category)}</span>
              </Label>
              <i className="story-draw block h-3 rounded-full bg-primary" style={{ width: `${Math.max((ms / most) * 100, 3)}%`, ...at(420 + index * 80) }} />
              <Figure delay={460 + index * 80} size="m">{spentTimeLabel(ms)}</Figure>
            </li>
          ))}
        </ul>
      )}
    </Split>
  );
}

export function SearchesPage({ summary, total }: { summary: RecapSummary; total: number }) {
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("recap_story_searches")}</Label>
        <Figure delay={220} size="xl">{getPlural("recap_story_searches_total", total)}</Figure>
        <Headline delay={300}>{getString("recap_story_searches_headline")}</Headline>
      </Column>
      <ol className="flex w-[min(38rem,46vw)] flex-col gap-3.5">
        {summary.video.topQueries.slice(0, SEARCHES).map((query, index) => (
          <li key={query.id} className="flex flex-col gap-3.5">
            <Rule delay={360 + index * 90} />
            <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-baseline gap-4">
              <Label delay={400 + index * 90}>{String(index + 1).padStart(2, "0")}</Label>
              <Reveal delay={420 + index * 90} className="text-[clamp(1.125rem,3.2vmin,1.75rem)] text-on-surface [font-family:var(--story-font-label)]">
                <span dir="auto" className="block truncate">
                  {query.name}
                  <span className="text-primary">_</span>
                </span>
              </Reveal>
              <Reveal delay={460 + index * 90} className="story-figure story-size-m text-primary">
                {`×${query.count}`}
              </Reveal>
            </div>
          </li>
        ))}
      </ol>
    </Split>
  );
}

/** Likes, saves and downloads, the ones the period has. */
export function KeptPage({ summary }: { summary: RecapSummary }) {
  const { actions } = summary.video;
  const kept = (
    [
      [actions.LIKE ?? 0, "recap_likes"],
      [actions.SAVE ?? 0, "recap_saves"],
      [actions.DOWNLOAD ?? 0, "recap_downloads"],
    ] as const
  ).filter(([count]) => count > 0);
  return (
    <Column centered>
      <Label delay={140}>{getString("recap_story_kept")}</Label>
      <Rule delay={300} className="w-full max-w-xl" />
      <div className="flex flex-wrap justify-center gap-4">
        {kept.map(([count, label], index) => (
          <StoryTile key={label} delay={400 + index * 70} value={count} label={getString(label)} strong={index === 0} />
        ))}
      </div>
    </Column>
  );
}
