import { useMemo, type CSSProperties } from "react";

import type { RecapSummary } from "../api/recap";
import { useChannelAvatar } from "../useChannelAvatar";
import { useDominantColor, type Rgb } from "../useDominantColor";
import { useProxiedImageUrl } from "../useProxiedImageUrl";
import type { StoryPage } from "./storyPages";

/** The tones pages without artwork take in turn after the first (`--story-tone-*` in App.css). */
const TONES = ["blue", "teal", "amber", "purple", "green", "orange", "pink"];

/**
 * A colour as a page's ground, raised surface and accent. The story is a dark stage in every theme,
 * as the player is, so each is mixed into the stage's own dark base and light ink, never the theme's.
 */
function seedTint(seed: string): CSSProperties {
  return {
    "--story-seed": seed,
    "--story-ground": `color-mix(in srgb, ${seed} 24%, var(--story-base))`,
    "--story-raised": `color-mix(in srgb, ${seed} 24%, var(--story-raised-base))`,
    "--story-accent": `color-mix(in srgb, ${seed} 45%, var(--story-ink))`,
  } as CSSProperties;
}

const asSeed = (color: Rgb | null): string | null => (color ? `rgb(${color.r} ${color.g} ${color.b})` : null);

function useArtworkSeed(url: string | undefined): string | null {
  return asSeed(useDominantColor(useProxiedImageUrl(url)));
}

/** Each page's colours: pages about a channel, video or artist take its colour, the rest a tone. */
export function useStoryTints(pages: StoryPage[], summary: RecapSummary): CSSProperties[] {
  const channel = summary.video.topChannels[0];
  const lookedUp = useChannelAvatar(channel && !channel.imageUrl ? channel.id : null);
  const channelSeed = useArtworkSeed(channel?.imageUrl || lookedUp || undefined);
  const videoSeed = useArtworkSeed(summary.video.topVideos[0]?.imageUrl);
  const artistSeed = useArtworkSeed(summary.music.topArtists[0]?.imageUrl);
  return useMemo(() => {
    let tones = 0;
    return pages.map((page) => {
      if (page.kind === "intro") return seedTint("var(--color-primary)");
      const artwork =
        page.kind === "topChannel"
          ? channelSeed
          : page.kind === "onRepeat"
            ? videoSeed
            : page.kind === "topArtist" || page.kind === "songs"
              ? artistSeed
              : page.kind === "summary"
                ? (channelSeed ?? artistSeed)
                : null;
      return seedTint(artwork ?? `var(--story-tone-${TONES[tones++ % TONES.length]!})`);
    });
  }, [pages, channelSeed, videoSeed, artistSeed]);
}
