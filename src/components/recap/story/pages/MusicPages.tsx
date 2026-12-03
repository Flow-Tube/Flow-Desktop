import type { RankedItem, RecapSummary } from "../../../../lib/api/recap";
import { getPlural, getString } from "../../../../lib/i18n/index";
import { Artwork } from "../StoryArtwork";
import { Column, Figure, Headline, Label, Reveal, Rule, Split } from "../StoryType";

const SIDE_A = 3;
const SONGS = 5;

/** The sleeve with the artist's picture, and the record sliding out of it. */
export function TopArtistPage({ artist, sharePercent }: { artist: RankedItem; sharePercent: number }) {
  return (
    <Split>
      <div className="relative me-[min(18vmin,9rem)] h-[min(44vmin,24rem)] w-[min(44vmin,24rem)]">
        <span className="story-disc absolute inset-3" />
        <Reveal delay={160} className="relative h-full w-full">
          <Artwork url={artist.imageUrl} className="block h-[min(44vmin,24rem)] w-[min(44vmin,24rem)] rounded-md" />
        </Reveal>
      </div>
      <Column>
        <Label delay={160}>{getString("recap_story_artist")}</Label>
        <Headline delay={220} size="xl" name>{artist.name}</Headline>
        <Figure delay={320} size="l">{getPlural("recap_plays_count", artist.count)}</Figure>
        <Rule delay={400} className="w-full" />
        <Label delay={520}>{getString("recap_story_artist_share", sharePercent)}</Label>
      </Column>
    </Split>
  );
}

function Track({ track, side, delay }: { track: RankedItem; side: string; delay: number }) {
  return (
    <li className="flex flex-col gap-3">
      <Rule delay={delay} />
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-baseline gap-4">
        <Label delay={delay + 40}>{side}</Label>
        <div className="flex min-w-0 flex-col gap-1">
          <Reveal delay={delay + 60} className="story-headline story-size-m text-on-surface">
            <span dir="auto" className="block truncate">{track.name || getString("recap_unnamed_item")}</span>
          </Reveal>
          {track.detail && (
            <Reveal delay={delay + 100} className="text-sm text-on-surface-variant">
              <span dir="auto" className="block truncate">{track.detail}</span>
            </Reveal>
          )}
        </div>
        <Reveal delay={delay + 120} className="story-label shrink-0 text-on-surface-variant">
          {getPlural("recap_plays_count", track.count)}
        </Reveal>
      </div>
    </li>
  );
}

/** The top songs as the two sides of a record. */
export function SongsPage({ summary }: { summary: RecapSummary }) {
  const tracks = summary.music.topTracks.slice(0, SONGS);
  const sides = [tracks.slice(0, SIDE_A), tracks.slice(SIDE_A)].filter((side) => side.length > 0);
  return (
    <Column>
      <Label delay={140}>{getString("recap_story_songs")}</Label>
      <div className="grid w-full gap-x-14 gap-y-6 md:grid-cols-2">
        {sides.map((side, sideIndex) => (
          <ol key={sideIndex} className="flex flex-col gap-4">
            {side.map((track, index) => (
              <Track
                key={track.id}
                track={track}
                side={getString(sideIndex === 0 ? "recap_story_side_a" : "recap_story_side_b", index + 1)}
                delay={240 + (sideIndex * SIDE_A + index) * 90}
              />
            ))}
          </ol>
        ))}
      </div>
    </Column>
  );
}
