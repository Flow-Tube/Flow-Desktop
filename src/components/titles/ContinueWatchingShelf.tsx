import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Info, X } from "lucide-react";

import type { ContinueItem } from "../../lib/api/titles";
import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { continueLine, episodeLabel, progressPercent, seasonProgressLine, timeLeft } from "../../lib/titles/continueCard";
import { titlePath } from "../../lib/titles/paths";
import { useSpoilerGuard } from "../../lib/titles/spoilers";
import { useBoolPref } from "../../lib/usePreference";
import { useTitlesStore } from "../../store/useTitlesStore";
import { useTitleWatchStore } from "../../store/useTitleWatchStore";
import type { MediaMenuAction } from "../ui/MediaMenu";
import { ShelfActionButton } from "../ui/ShelfActionButton";
import { ShelfScroller } from "../ui/ShelfScroller";
import { VideoCard } from "../video/VideoCard";
import { SpoilerCover } from "./Spoiler";

const CARD_WIDTH = 320;
/** The middle of a 16:9 thumbnail 280 or 320 wide, below the shelf's top padding. */
const THUMB_MIDDLE = "top-[91px] md:top-[102px]";

const CHIP = "rounded-md bg-chrome-black/75 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-chrome-white";

function Badges({ item, hidden }: { item: ContinueItem; hidden: boolean }) {
  const episode = episodeLabel(item);
  const left = item.upNext ? getString("titles_continue_up_next") : timeLeft(item);
  return (
    <>
      <SpoilerCover hidden={hidden && item.still !== null} />
      {episode || item.new ? (
        <span className="absolute start-2 top-2 z-10 flex gap-1">
          {episode ? <span className={CHIP}>{episode}</span> : null}
          {item.new ? <span className="rounded-md bg-primary px-1.5 py-0.5 text-[11px] font-semibold text-on-primary">{getString("titles_new_episode")}</span> : null}
        </span>
      ) : null}
      {left ? <span className={`absolute bottom-2.5 end-2 z-10 ${CHIP}`}>{left}</span> : null}
    </>
  );
}

/** One movie or episode to go on with; `onChanged` reads the list again after a mark or removal. */
export function ContinueCard({ item, onChanged, className = "w-[280px] shrink-0 snap-start md:w-[320px]" }: { item: ContinueItem; onChanged?: () => void; className?: string }) {
  const navigate = useNavigate();
  const watch = useTitleWatchStore((s) => s.watch);
  const dismiss = useTitlesStore((s) => s.dismissContinue);
  const setWatched = useTitlesStore((s) => s.setWatched);
  const loadContinue = useTitlesStore((s) => s.loadContinue);
  const { title } = item;
  // An episode not started yet could give the show away; one already started has been seen.
  const hidden = useSpoilerGuard()(item.mediaId, !item.upNext || item.season === null);
  const line = continueLine(item, hidden);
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
        onChanged?.();
      },
    },
    {
      id: "remove",
      label: getString("titles_continue_remove"),
      icon: <X size={18} />,
      danger: true,
      onSelect: async () => {
        await dismiss(item);
        onChanged?.();
      },
    },
  ];
  return (
    <div className={className}>
      <VideoCard
        video={video}
        variant={item.upNext ? "default" : "continue"}
        hideChannelAvatar
        thumbnailWidth={CARD_WIDTH}
        onPlay={play}
        menuActions={actions}
        thumbnailOverlay={<Badges item={item} hidden={hidden} />}
        reasonLine={seasonProgressLine(item) ?? undefined}
      />
    </div>
  );
}

/**
 * The movie or episode each title was left on, as YouTube's continue watching shelf shows videos;
 * a card plays it from where it stopped. Follows the same Continue watching switch.
 */
export function ContinueWatchingShelf() {
  const navigate = useNavigate();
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
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_row_continue")}</h2>
        <ShelfActionButton label={getString("titles_up_next_all")} onClick={() => navigate("/titles/up-next")} />
      </div>
      <ShelfScroller navTopClassName={THUMB_MIDDLE} className="hide-scrollbar -mx-3 -mt-2 flex snap-x scroll-px-3 gap-4 px-3 pb-3 pt-3">
        {items.map((item) => (
          <ContinueCard key={item.title.id} item={item} />
        ))}
      </ShelfScroller>
    </section>
  );
}
