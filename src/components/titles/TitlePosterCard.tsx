import { useCallback, useRef, useState, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDownToLine, BookmarkPlus, CircleCheck, Clapperboard, Film, Info, Link2, ListPlus, MoreVertical, Play, Trash2 } from "lucide-react";

import type { TitleKind } from "../../lib/api/titles";
import { copyText } from "../../lib/clipboard";
import { alignToEnd, growFromPoint, joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { IS_LINUX_RUNTIME, hoverMotion } from "../../lib/platform";
import { cardPlayLabel, cardPlayRequest, cardSummary, cardTrailer, titleIdOf, tmdbLink } from "../../lib/titles/titleCardActions";
import { titlePath } from "../../lib/titles/paths";
import { posterColorSample } from "../../lib/titles/posterColor";
import { listItemOf } from "../../lib/titles/titleLists";
import { useOpenTrailer } from "../../lib/titles/useOpenTrailer";
import { useDominantColor } from "../../lib/useDominantColor";
import { useImageFallback } from "../../lib/useImageFallback";
import { useTitlesStore, watchedIds } from "../../store/useTitlesStore";
import { useTitleListsStore } from "../../store/useTitleListsStore";
import { useTitleWatchStore } from "../../store/useTitleWatchStore";
import { useUiStore } from "../../store/useUiStore";
import type { MenuAnchor } from "../ui/AnchoredPortalMenu";
import { ColorWash, COLOR_WASH_HOST } from "../ui/ColorWash";
import { useOpenTitleDownload } from "../../lib/titles/useOpenTitleDownload";
import { useTitleDownloadActions, useTitleDownloadState } from "../../lib/titles/useTitleDownloadState";
import { MediaMenu, type MediaMenuAction } from "../ui/MediaMenu";
import { STATUS_ICONS, statusLabel } from "./tracker/trackStatus";
import { useStatusActions, useTrackedEntry } from "./tracker/useStatusActions";
import { usePoster } from "../../lib/titles/posters";
import { posterAtWidth } from "../../lib/titles/tmdbImages";

export interface PosterItem {
  kind: TitleKind;
  tmdb: number;
  title: string;
  year: number | null;
  poster: string | null;
  /** A short note over the poster, such as a source's "Ep 9 · Dub IT". */
  badge?: string | null;
}

/** One id per title across movies and shows, which TMDB numbers apart. */
export const posterId = (item: PosterItem) => `${item.kind}:${item.tmdb}`;

interface TitlePosterCardProps {
  item: PosterItem;
  saved?: boolean;
  /** How far into it the viewer got, 0 to 100, as a line along the poster's foot. */
  progress?: number;
  /** Replaces the year and kind under the title, such as the role someone played. */
  caption?: string | null;
  /** Actions the page adds to the card's menu, such as taking it out of a list. */
  extraActions?: MediaMenuAction[];
  /** Replaces opening the title's page, such as playing a saved copy; the menu still opens the page. */
  onOpen?: () => void;
}

export function TitlePoster({ src, alt, className = "" }: { src: string | null; alt: string; className?: string }) {
  const { src: displaySrc, onError } = useImageFallback([posterAtWidth(src)]);
  return (
    <div className={`relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-surface-container-high ${className}`}>
      {displaySrc ? (
        <img src={displaySrc} alt={alt} loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" />
      ) : (
        <div className="grid h-full w-full place-items-center text-chrome-neutral-500">
          <Film className="h-10 w-10" />
        </div>
      )}
    </div>
  );
}

/** Play, status, watched, trailer, page and link, as YouTube cards offer theirs. */
function useCardActions(item: PosterItem, onStatus: () => void): MediaMenuAction[] {
  const navigate = useNavigate();
  const openDownload = useOpenTitleDownload();
  const downloads = useTitleDownloadActions();
  const download = useTitleDownloadState(titleIdOf(item));
  const openTrailer = useOpenTrailer();
  const watch = useTitleWatchStore((s) => s.watch);
  const entry = useTrackedEntry(titleIdOf(item));
  const setWatched = useTitlesStore((s) => s.setWatched);
  const shelf = useTitlesStore((s) => s.continueItems?.find((c) => c.title.id === titleIdOf(item)));
  const watched = useTitlesStore((s) => watchedIds(s.progress[`${item.kind}:${item.tmdb}`]).has(titleIdOf(item)));
  const openAddToList = useTitleListsStore((s) => s.openAdd);
  const toast = (message: string, variant: "info" | "error" = "info") => useUiStore.getState().showToast({ variant, message });
  const actions: MediaMenuAction[] = [
    {
      id: "play",
      label: cardPlayLabel(item, shelf),
      tileLabel: getString("titles_play"),
      icon: <Play size={18} />,
      group: "quick",
      onSelect: async () => {
        const request = await cardPlayRequest(item, shelf).catch(() => null);
        if (request) watch(request);
        else navigate(titlePath(item.kind, item.tmdb));
      },
    },
    (() => {
      const StatusIcon = entry ? STATUS_ICONS[entry.status] : BookmarkPlus;
      return {
        id: "status",
        label: entry ? statusLabel(entry.status) : getString("titles_add_to_list"),
        tileLabel: entry ? statusLabel(entry.status) : getString("titles_tile_add"),
        icon: <StatusIcon size={18} />,
        group: "quick" as const,
        active: entry !== null,
        onSelect: onStatus,
      };
    })(),
    {
      id: "trailer",
      label: getString("titles_watch_trailer"),
      tileLabel: getString("titles_tile_trailer"),
      icon: <Clapperboard size={18} />,
      group: "quick",
      onSelect: async () => {
        const trailer = await cardTrailer(item).catch(() => null);
        if (trailer) openTrailer(trailer, item.title);
        else toast(getString("titles_no_trailer"));
      },
    },
    {
      id: "link",
      label: getString("titles_copy_tmdb"),
      tileLabel: getString("titles_tile_link"),
      icon: <Link2 size={18} />,
      group: "quick",
      onSelect: async () => {
        if (await copyText(tmdbLink(item))) toast(getString("titles_link_copied"));
      },
    },
    {
      id: "add-to-list",
      label: getString("titles_add_to_custom_list"),
      icon: <ListPlus size={18} />,
      group: "library",
      onSelect: () => openAddToList([listItemOf(item)]),
    },
    {
      id: "open",
      label: getString(item.kind === "movie" ? "titles_go_to_movie" : "titles_go_to_show"),
      icon: <Info size={18} />,
      group: "go",
      onSelect: () => navigate(titlePath(item.kind, item.tmdb)),
    },
  ];
  // A show is marked and downloaded episode by episode on its page.
  if (item.kind === "movie") {
    const downloaded = download.saved;
    actions.push(
      downloaded
        ? {
            id: "download",
            label: getString("titles_download_delete"),
            icon: <Trash2 size={18} />,
            group: "library",
            danger: true,
            onSelect: () => downloads.remove([downloaded.mediaId]),
          }
        : {
            id: "download",
            label: getString(download.job ? "titles_download_in_downloads" : "titles_download"),
            icon: <ArrowDownToLine size={18} />,
            group: "library",
            onSelect: () => (download.job ? navigate("/downloads") : openDownload(titleIdOf(item), item.tmdb)),
          },
    );
    actions.push({
      id: "watched",
      label: getString(watched ? "titles_mark_unwatched" : "titles_mark_watched"),
      icon: <CircleCheck size={18} />,
      group: "library",
      active: watched,
      onSelect: () => setWatched("movie", item.tmdb, [titleIdOf(item)], !watched),
    });
  }
  return actions;
}

/** A movie or show poster that opens its page, with YouTube cards' hover colour and menu. */
export function TitlePosterCard({ item, saved = false, progress = 0, caption = null, extraActions, onOpen }: TitlePosterCardProps) {
  const meta = joinIsolated([item.year ? String(item.year) : null, getString(item.kind === "movie" ? "titles_kind_movie" : "titles_kind_tv")]);
  const [hovered, setHovered] = useState(false);
  const [primed, setPrimed] = useState(false);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  // The status menu opens where the card's menu was, once that one has closed.
  const lastAnchor = useRef<MenuAnchor | null>(null);
  const [statusAnchor, setStatusAnchor] = useState<MenuAnchor | null>(null);
  const status = useTrackedEntry(titleIdOf(item))?.status ?? null;
  const StatusMark = saved && status ? STATUS_ICONS[status] : null;
  const statusActions = useStatusActions(cardSummary(item));
  // The viewer's own pick, where there is one, everywhere the card is drawn.
  const poster = usePoster(item.kind, item.tmdb, item.poster);
  const { src: posterSrc } = useImageFallback([poster]);
  // The colour is read only once the pointer first reaches the card; Linux uses the neutral wash.
  const color = useDominantColor(primed && !IS_LINUX_RUNTIME ? posterColorSample(posterSrc) : null);
  const cardActions = useCardActions(item, () => setStatusAnchor(lastAnchor.current));
  const actions = extraActions ? [...cardActions, ...extraActions] : cardActions;

  const openAt = useCallback((event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    lastAnchor.current = { top: event.clientY, ...growFromPoint(event.clientX) };
    setAnchor(lastAnchor.current);
  }, []);
  const openFromButton = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    lastAnchor.current = { top: rect.bottom + 4, ...alignToEnd(rect) };
    setAnchor((open) => (open ? null : lastAnchor.current));
  }, []);

  return (
    <div
      className={`group relative ${COLOR_WASH_HOST} -m-1.5 rounded-xl p-1.5`}
      onMouseEnter={() => {
        setHovered(true);
        setPrimed(true);
      }}
      onMouseLeave={() => setHovered(false)}
      onContextMenu={openAt}
    >
      <ColorWash active={hovered || anchor !== null} color={color} alpha={0.2} />
      <Link
        to={titlePath(item.kind, item.tmdb)}
        onClick={
          onOpen
            ? (event) => {
                event.preventDefault();
                onOpen();
              }
            : undefined
        }
        className="flex min-w-0 flex-col gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="relative">
          <TitlePoster src={poster} alt={item.title} className={hoverMotion("transition-opacity duration-200 ease-out group-hover:opacity-90")} />
          {item.badge ? (
            <span className="absolute start-2 top-2 max-w-[calc(100%-3rem)] truncate rounded-full bg-chrome-black/75 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-chrome-white">
              {item.badge}
            </span>
          ) : null}
          {progress > 0 ? (
            <span className="absolute inset-x-0 bottom-0 h-1 overflow-hidden rounded-b-xl bg-chrome-white/30" aria-hidden="true">
              <span className="block h-full bg-primary" style={{ width: `${progress}%` }} />
            </span>
          ) : null}
          {StatusMark && status ? (
            <span
              className="absolute end-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-chrome-black/70 text-chrome-white transition-opacity duration-200 ease-out group-hover:opacity-0"
              title={statusLabel(status)}
            >
              <StatusMark className="h-4 w-4" />
            </span>
          ) : null}
        </div>
        <div className="min-w-0 px-0.5">
          <p dir="auto" className="line-clamp-2 text-sm font-medium text-chrome-neutral-100 transition-colors duration-200 ease-out group-hover:text-chrome-neutral-50">
            {item.title}
          </p>
          <p dir={caption ? "auto" : undefined} className="mt-0.5 line-clamp-2 text-xs tabular-nums text-chrome-neutral-400">{caption ?? meta}</p>
        </div>
      </Link>
      <button
        type="button"
        onClick={openFromButton}
        aria-label={getString("titles_card_options", item.title)}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        className={`absolute end-3.5 top-3.5 grid h-8 w-8 place-items-center rounded-full bg-chrome-black/70 text-chrome-white transition-opacity duration-200 ease-out hover:bg-chrome-black/85 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          anchor ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        <MoreVertical size={18} />
      </button>
      {anchor ? (
        <MediaMenu
          anchor={anchor}
          onClose={() => setAnchor(null)}
          header={{ title: item.title, subtitle: meta, image: poster, imageShape: "portrait" }}
          actions={actions}
        />
      ) : null}
      {statusAnchor ? (
        <MediaMenu
          anchor={statusAnchor}
          onClose={() => setStatusAnchor(null)}
          header={{ title: item.title, subtitle: meta, image: poster, imageShape: "portrait" }}
          actions={statusActions}
        />
      ) : null}
    </div>
  );
}
