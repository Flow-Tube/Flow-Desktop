import type { RankedItem, RecapSummary } from "../../../../lib/api/recap";
import { joinIsolated } from "../../../../lib/direction";
import { getPlural, getString } from "../../../../lib/i18n/index";
import { spentTimeLabel } from "../../../../lib/recap/recapFormat";
import { useCountUp } from "../../../../lib/recap/useCountUp";
import { Artwork, Portrait } from "../StoryArtwork";
import { Body, Column, Figure, Headline, Label, Reveal, Rule, Split, StoryChip, StoryTile } from "../StoryType";

const TOPICS = 7;
const NEW_FACES = 8;
const SHORT_LIST = 3;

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
        <Figure delay={300} size="xl">×{video.count}</Figure>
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
  const saved = useCountUp(summary.video.sponsorSavedMs);
  return (
    <Column>
      <Label delay={140}>{getString("recap_story_sponsor")}</Label>
      <Figure delay={220} size="hero">{spentTimeLabel(saved)}</Figure>
      <Body delay={320}>{getString("recap_sponsor_label")}</Body>
    </Column>
  );
}
