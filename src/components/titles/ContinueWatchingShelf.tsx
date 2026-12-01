import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Info, X } from "lucide-react";

import type { ContinueItem } from "../../lib/api/titles";
import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { continueLine, episodeLabel, progressPercent, timeLeft } from "../../lib/titles/continueCard";
import { titlePath } from "../../lib/titles/paths";
import { useBoolPref } from "../../lib/usePreference";
import { useTitlesStore } from "../../store/useTitlesStore";
import { useTitleWatchStore } from "../../store/useTitleWatchStore";
import type { MediaMenuAction } from "../ui/MediaMenu";
import { ShelfScroller } from "../ui/ShelfScroller";
import { VideoCard } from "../video/VideoCard";

const CARD_WIDTH = 320;
/** The middle of a 16:9 thumbnail 280 or 320 wide, below the shelf's top padding. */
const THUMB_MIDDLE = "top-[91px] md:top-[102px]";

function Badges({ item }: { item: ContinueItem }) {
  const episode = episodeLabel(item);
  const left = item.upNext ? getString("titles_continue_up_next") : timeLeft(item);
  const chip = "absolute z-10 rounded-md bg-chrome-black/75 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-chrome-white";
  return (
    <>
      {episode ? <span className={`${chip} start-2 top-2`}>{episode}</span> : null}
      {left ? <span className={`${chip} bottom-2.5 end-2`}>{left}</span> : null}
    </>
  );
}

function ContinueCard({ item }: { item: ContinueItem }) {
  const navigate = useNavigate();
  const watch = useTitleWatchStore((s) => s.watch);
  const dismiss = useTitlesStore((s) => s.dismissContinue);
  const setWatched = useTitlesStore((s) => s.setWatched);
  const loadContinue = useTitlesStore((s) => s.loadContinue);
  const { title } = item;
  const line = continueLine(item);
  const video = useMemo(
    () => ({
      id: item.mediaId,
      title: title.title,
      channelName: line,
      thumbnailUrl: item.still,
      watchProgressPercent: progressPercent(item),
    }),
    [item, title.title, line],
  );
  const play = () =>
    watch({
      mediaId: item.mediaId,
      kind: title.kind,
      tmdb: title.tmdb,
      title: title.title,
      detail: item.season !== null && item.episode !== null ? line : null,
      episode: item.season !== null && item.episode !== null ? { season: item.season, number: item.episode } : null,
    });
  const actions: MediaMenuAction[] = [
    {
      id: "open",
      label: getString(title.kind === "movie" ? "titles_go_to_movie" : "titles_go_to_show"),
      icon: <Info size={18} />,
      onSelect: () => navigate(titlePath(title.kind, title.tmdb)),
    },
    {
      id: "watched",
      label: getString("titles_mark_watched"),
      icon: <Check size={18} />,
      onSelect: async () => {
        await setWatched(title.kind, title.tmdb, [item.mediaId], true);
        await loadContinue();
      },
    },
    {
      id: "remove",
      label: getString("titles_continue_remove"),
      icon: <X size={18} />,
      danger: true,
      onSelect: () => dismiss(item),
    },
  ];
  return (
    <div className="w-[280px] shrink-0 snap-start md:w-[320px]">
      <VideoCard
        video={video}
        variant={item.upNext ? "default" : "continue"}
        hideChannelAvatar
        thumbnailWidth={CARD_WIDTH}
        onPlay={play}
        menuActions={actions}
        thumbnailOverlay={<Badges item={item} />}
      />
    </div>
  );
}

/**
 * The movie or episode each title was left on, as YouTube's continue watching shelf shows videos;
 * a card plays it from where it stopped. Follows the same Continue watching switch.
 */
export function ContinueWatchingShelf() {
  const [enabled] = useBoolPref(SETTINGS.CONTINUE_WATCHING_ENABLED, true);
  const items = useTitlesStore((s) => s.continueItems);
  const load = useTitlesStore((s) => s.loadContinue);
  // The player closing changes where things stand, so the shelf reads again each time it shows.
  const playing = useTitleWatchStore((s) => s.request !== null);
  useEffect(() => {
    if (enabled && !playing) void load();
  }, [enabled, playing, load]);
  if (!enabled || !items || items.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_row_continue")}</h2>
      <ShelfScroller navTopClassName={THUMB_MIDDLE} className="hide-scrollbar -mx-3 -mt-2 flex snap-x scroll-px-3 gap-4 px-3 pb-3 pt-3">
        {items.map((item) => (
          <ContinueCard key={item.title.id} item={item} />
        ))}
      </ShelfScroller>
    </section>
  );
}
