import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { CircleCheck, Circle, MoreVertical, Play, Tv } from "lucide-react";

import type { Episode } from "../../lib/api/titles";
import type { EpisodeFlags } from "../../lib/titles/filler";
import { alignToEnd, joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { formatAirDate } from "../../lib/titles/format";
import { useImageFallback } from "../../lib/useImageFallback";
import type { MenuAnchor } from "../ui/AnchoredPortalMenu";
import { MediaMenu, type MediaMenuAction } from "../ui/MediaMenu";
import { useSpoilerGuard } from "../../lib/titles/spoilers";
import { SelectableRow } from "../common/SelectableRow";
import { EpisodeFlagBadge } from "./EpisodeFlagBadge";
import { SpoilerCover, SpoilerText } from "./Spoiler";

function Still({ src, percent, hidden }: { src: string | null; percent: number; hidden: boolean }) {
  const { src: displaySrc, onError } = useImageFallback([src]);
  return (
    <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-xl bg-surface-container-high sm:w-44">
      {displaySrc ? (
        <img src={displaySrc} alt="" loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" />
      ) : (
        <div className="grid h-full w-full place-items-center text-chrome-neutral-500">
          <Tv className="h-6 w-6" />
        </div>
      )}
      <SpoilerCover hidden={hidden && displaySrc !== null} />
      {percent > 0 ? (
        <span className="absolute inset-x-0 bottom-0 h-1 bg-chrome-white/30" aria-hidden="true">
          <span className="block h-full bg-primary" style={{ width: `${Math.min(100, percent)}%` }} />
        </span>
      ) : null}
    </div>
  );
}

interface EpisodeListProps {
  episodes: Episode[];
  watched: ReadonlySet<string>;
  /** How far into each started episode, 0 to 100, by id. */
  progress: ReadonlyMap<string, number>;
  onToggle: (episode: Episode) => void;
  onPlay: (episode: Episode) => void;
  /** An extra button before Play, such as the episode's download. */
  extraAction?: (episode: Episode) => ReactNode;
  /** The episode's options menu. */
  menuActions?: (episode: Episode) => MediaMenuAction[];
  /** An episode a link pointed at: scrolled to and outlined. */
  focusId?: string | null;
  /** The still plays the episode too, where playing is what a row is for. */
  stillPlays?: boolean;
  /** Rows become check boxes, as in the Downloads page's Select. */
  selection?: { selected: ReadonlySet<string>; onToggle: (episode: Episode) => void } | null;
  /** Anime filler and recap episodes, badged. */
  flags?: EpisodeFlags;
}

const ROUND_BUTTON =
  "grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

export function EpisodeList({ episodes, watched, progress, onToggle, onPlay, extraAction, menuActions, focusId = null, stillPlays = false, selection = null, flags }: EpisodeListProps) {
  const focusRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: "center" });
  }, [focusId, episodes]);
  const [menu, setMenu] = useState<{ episode: Episode; anchor: MenuAnchor } | null>(null);
  const isHidden = useSpoilerGuard();
  const openMenu = (event: MouseEvent<HTMLButtonElement>, episode: Episode) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu((open) => (open?.episode.id === episode.id ? null : { episode, anchor: { top: rect.bottom + 4, ...alignToEnd(rect) } }));
  };
  return (
    <>
    <ol className="flex flex-col gap-2">
      {episodes.map((episode) => {
        const done = watched.has(episode.id);
        const hidden = isHidden(episode.id, done);
        const meta = joinIsolated([
          formatAirDate(episode.airDate),
          episode.runtimeMin ? getString("titles_runtime_minutes", episode.runtimeMin) : null,
        ]);
        // While selecting, the row's buttons give way to the check mark at its end.
        const row = (
          <div className={`surface-panel flex items-start gap-4 rounded-2xl p-3 ${selection ? "pe-12" : ""} ${episode.id === focusId ? "ring-2 ring-primary" : ""}`}>
            {stillPlays && !selection ? (
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                onClick={() => onPlay(episode)}
                className="shrink-0 rounded-xl transition-opacity duration-200 ease-out hover:opacity-90"
              >
                <Still src={episode.still} percent={progress.get(episode.id) ?? 0} hidden={hidden} />
              </button>
            ) : (
              <Still src={episode.still} percent={progress.get(episode.id) ?? 0} hidden={hidden} />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-chrome-neutral-100">
                <span className="tabular-nums text-chrome-neutral-400">{episode.number}. </span>
                {hidden ? (
                  getString("titles_episode_number", episode.number)
                ) : (
                  <bdi>{episode.name || getString("titles_episode_number", episode.number)}</bdi>
                )}
                {flags?.[episode.id] ? (
                  <>
                    {" "}
                    <EpisodeFlagBadge flag={flags[episode.id]!} />
                  </>
                ) : null}
              </p>
              {meta ? <p className="mt-0.5 text-xs tabular-nums text-chrome-neutral-400">{meta}</p> : null}
              {episode.overview || (hidden && episode.name) ? (
                <SpoilerText id={episode.id} hidden={hidden} className="mt-1">
                  <span dir="auto" className="line-clamp-2 text-sm text-chrome-neutral-400">
                    {hidden ? joinIsolated([episode.name, episode.overview]) : episode.overview}
                  </span>
                </SpoilerText>
              ) : null}
            </div>
            {selection ? null : (
              <>
                {extraAction?.(episode)}
                <button
                  type="button"
                  aria-label={getString("titles_play_episode", episode.number)}
                  title={getString("titles_play")}
                  onClick={() => onPlay(episode)}
                  className={ROUND_BUTTON}
                >
                  <Play className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-pressed={done}
                  aria-label={getString(done ? "titles_mark_unwatched" : "titles_mark_watched")}
                  title={getString(done ? "titles_mark_unwatched" : "titles_mark_watched")}
                  onClick={() => onToggle(episode)}
                  className={ROUND_BUTTON}
                >
                  {done ? <CircleCheck className="h-5 w-5 text-primary" /> : <Circle className="h-5 w-5" />}
                </button>
                {menuActions ? (
                  <button
                    type="button"
                    aria-label={getString("titles_episode_options", episode.number)}
                    aria-haspopup="menu"
                    aria-expanded={menu?.episode.id === episode.id}
                    onClick={(event) => openMenu(event, episode)}
                    className={ROUND_BUTTON}
                  >
                    <MoreVertical className="h-5 w-5" />
                  </button>
                ) : null}
              </>
            )}
          </div>
        );
        return (
          <li key={episode.id} data-episode-id={episode.id} ref={episode.id === focusId ? focusRef : undefined}>
            {selection ? (
              <SelectableRow selecting selected={selection.selected.has(episode.id)} onToggle={() => selection.onToggle(episode)}>
                {row}
              </SelectableRow>
            ) : (
              row
            )}
          </li>
        );
      })}
    </ol>
    {menu && menuActions ? (
      <MediaMenu
        anchor={menu.anchor}
        onClose={() => setMenu(null)}
        header={{ title: menu.episode.name || getString("titles_episode_number", menu.episode.number), image: menu.episode.still, imageShape: "landscape" }}
        actions={menuActions(menu.episode)}
      />
    ) : null}
    </>
  );
}
