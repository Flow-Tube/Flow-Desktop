import type { EpisodeFlag } from "../../lib/api/titles";
import { getString } from "../../lib/i18n/index";

const LABEL = { filler: "titles_episode_filler", recap: "titles_episode_recap" } as const;

/** Marks an anime episode outside the main story, as MyAnimeList lists it. */
export function EpisodeFlagBadge({ flag }: { flag: EpisodeFlag }) {
  const tone = flag === "filler" ? "bg-primary/15 text-primary" : "bg-chrome-neutral-500/20 text-chrome-neutral-300";
  return <span className={`inline-block shrink-0 rounded-full px-2 py-0.5 align-middle text-[11px] font-medium ${tone}`}>{getString(LABEL[flag])}</span>;
}
