import { useEffect, useMemo, useRef, useState } from "react";
import { CircleCheck, Tv, X } from "lucide-react";

import type { Episode } from "../../../lib/api/titles";
import { interfaceDir } from "../../../lib/direction";
import { getPlural, getString } from "../../../lib/i18n/index";
import { useSeason, useShow } from "../../../lib/titles/useTitles";
import { useImageFallback } from "../../../lib/useImageFallback";
import { titleKey, useTitlesStore, watchedIds } from "../../../store/useTitlesStore";
import { Select } from "../../ui/Select";
import { useSpoilerGuard } from "../../../lib/titles/spoilers";
import { SpoilerCover } from "../Spoiler";
import { EpisodeFlagBadge } from "../EpisodeFlagBadge";
import { useEpisodeFlags, useHideFiller } from "../../../lib/titles/filler";

function Still({ src, percent, hidden }: { src: string | null; percent: number; hidden: boolean }) {
  const image = useImageFallback([src]);
  return (
    <span className="relative grid aspect-video w-28 shrink-0 place-items-center overflow-hidden rounded-lg bg-chrome-white/10 text-chrome-white/50">
      {image.src ? <img src={image.src} alt="" loading="lazy" decoding="async" onError={image.onError} className="h-full w-full object-cover" /> : <Tv size={18} />}
      <SpoilerCover hidden={hidden && image.src !== null} />
      {percent > 0 ? (
        <span className="absolute inset-x-0 bottom-0 h-1 bg-chrome-white/30" aria-hidden="true">
          <span className="block h-full bg-primary" style={{ width: `${Math.min(100, percent)}%` }} />
        </span>
      ) : null}
    </span>
  );
}

interface EpisodePanelProps {
  show: number;
  season: number;
  episode: number;
  onPick: (season: number, episode: Episode) => void;
  onClose: () => void;
}

/** Seasons and episodes beside the video, to move through a show without leaving the player. */
export function EpisodePanel({ show, season, episode, onPick, onClose }: EpisodePanelProps) {
  const details = useShow(show);
  const [picked, setPicked] = useState(season);
  const seasonData = useSeason(show, picked);
  const flags = useEpisodeFlags(show, picked, details.data?.anime ?? false);
  const [hideFiller] = useHideFiller();
  const rows = useTitlesStore((s) => s.progress[titleKey("tv", show)]);
  const watched = useMemo(() => watchedIds(rows), [rows]);
  const progress = useMemo(
    () => new Map((rows ?? []).filter((r) => !r.watched && r.durationMs > 0).map((r) => [r.mediaId, (r.positionMs / r.durationMs) * 100])),
    [rows],
  );
  const isHidden = useSpoilerGuard();
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: "center" });
  }, [seasonData.data]);

  const seasons = (details.data?.seasons ?? []).filter((s) => s.episodeCount > 0);
  const seasonLabel = (number: number, name: string) =>
    number === 0 ? getString("titles_specials") : name || getString("titles_season_number", number);

  return (
    <aside
      dir={interfaceDir()}
      aria-label={getString("titles_player_episodes")}
      onPointerMove={(event) => event.stopPropagation()}
      className="absolute bottom-24 end-3 top-3 z-40 flex w-[min(360px,calc(100%-1.5rem))] flex-col gap-3 rounded-2xl bg-chrome-black/90 p-3 text-chrome-white shadow-2xl"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-base font-bold">{getString("titles_player_episodes")}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={getString("titles_player_close_episodes")}
          title={getString("titles_player_close_episodes")}
          className="grid h-8 w-8 place-items-center rounded-full transition-colors duration-200 ease-out hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <X size={18} />
        </button>
      </div>
      {seasons.length > 1 ? (
        <Select
          value={String(picked)}
          onChange={(value) => setPicked(Number(value))}
          options={seasons.map((s) => ({ value: String(s.number), label: `${seasonLabel(s.number, s.name)} · ${getPlural("titles_episodes_count", s.episodeCount)}` }))}
        />
      ) : null}
      <ol className="hide-scrollbar -mx-1 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1">
        {(seasonData.data?.episodes ?? []).map((item) => {
          const playing = picked === season && item.number === episode;
          // Hide filler leaves filler out, but never the episode playing.
          if (hideFiller && !playing && flags[item.id] === "filler") return null;
          const done = watched.has(item.id);
          // Picking an episode here plays it, which shows it anyway; the playing one is never hidden.
          const hidden = !playing && isHidden(item.id, done);
          return (
            <li key={item.id}>
              <button
                ref={playing ? current : undefined}
                type="button"
                aria-current={playing}
                onClick={() => !playing && onPick(picked, item)}
                className={`flex w-full items-center gap-3 rounded-xl p-1.5 text-start transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${playing ? "bg-chrome-white/15" : "hover:bg-chrome-white/10"}`}
              >
                <Still src={item.still} percent={playing ? 0 : (progress.get(item.id) ?? 0)} hidden={hidden} />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="line-clamp-2 text-sm font-medium">
                    <span className="tabular-nums text-chrome-white/60">{item.number}. </span>
                    {hidden ? getString("titles_episode_number", item.number) : item.name || getString("titles_episode_number", item.number)}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-xs text-chrome-white/60">
                    {playing ? <span className="font-semibold text-primary">{getString("titles_player_playing")}</span> : null}
                    {!playing && done ? <CircleCheck size={13} className="text-primary" /> : null}
                    {item.runtimeMin ? <span className="tabular-nums">{getString("titles_runtime_minutes", item.runtimeMin)}</span> : null}
                    {flags[item.id] ? <EpisodeFlagBadge flag={flags[item.id]!} /> : null}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
