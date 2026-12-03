import { useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { MoreVertical, NotebookPen, Pencil, Repeat, Trash2 } from "lucide-react";

import { removeDiaryLine, type DiaryEntry, type DiaryKind } from "../../../lib/api/titleTracker";
import { alignToEnd, joinIsolated } from "../../../lib/direction";
import { getPlural, getString } from "../../../lib/i18n/index";
import { diaryMonths, starsOf } from "../../../lib/titles/diary";
import { titlePath } from "../../../lib/titles/paths";
import { useTitleDiary } from "../../../lib/titles/useTitleDiary";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { useUiStore } from "../../../store/useUiStore";
import { CategoryChips } from "../../layout/CategoryChips";
import type { MenuAnchor } from "../../ui/AnchoredPortalMenu";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { LoadMoreRow } from "../../ui/LoadMoreRow";
import { MediaMenu } from "../../ui/MediaMenu";
import { SkeletonLoader } from "../../ui/SkeletonLoader";
import { StarRating } from "../../ui/StarRating";
import { TitlePoster } from "../TitlePosterCard";
import { LogWatchDialog } from "./LogWatchDialog";
import { usePoster } from "../../../lib/titles/posters";

const KINDS: DiaryKind[] = ["all", "movies", "episodes"];
const KIND_LABELS = { all: "history_filter_all", movies: "titles_section_movies", episodes: "titles_diary_episodes" } as const;

function monthLabel(start: Date | null): string {
  return start ? start.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : getString("titles_diary_before");
}

/** What a line covers besides its title: the episode, or how many a bulk mark took in. */
function lineDetail(entry: DiaryEntry): string | null {
  if (entry.episodes !== null) return getPlural("titles_episodes_count", entry.episodes);
  if (entry.season !== null && entry.episode !== null) return getString("titles_diary_episode", entry.season, entry.episode);
  return null;
}

function DiaryRow({ entry, onMenu }: { entry: DiaryEntry; onMenu: (event: MouseEvent<HTMLButtonElement>, entry: DiaryEntry) => void }) {
  const poster = usePoster(entry.kind, entry.tmdb, entry.poster);
  const day = entry.watchedAt === null ? null : new Date(entry.watchedAt);
  return (
    <li className="flex items-center gap-4 rounded-2xl px-2 py-2 transition-colors duration-200 ease-out hover:bg-surface-container">
      <div className="w-10 shrink-0 text-center tabular-nums">
        {day ? (
          <>
            <p className="text-lg font-bold leading-6 text-chrome-neutral-100">{day.getDate()}</p>
            <p className="text-[11px] uppercase text-chrome-neutral-500">{day.toLocaleDateString(undefined, { weekday: "short" })}</p>
          </>
        ) : null}
      </div>
      <Link
        to={titlePath(entry.kind, entry.tmdb)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="w-10 shrink-0">
          <TitlePoster src={poster} alt="" />
        </div>
        <div className="min-w-0 flex-1">
          <p dir="auto" className="truncate text-sm font-medium text-chrome-neutral-100">{entry.title}</p>
          <p className="truncate text-xs tabular-nums text-chrome-neutral-400">{joinIsolated([lineDetail(entry)])}</p>
          {entry.note ? <p dir="auto" className="mt-0.5 line-clamp-1 text-xs text-chrome-neutral-500">{entry.note}</p> : null}
        </div>
      </Link>
      <div className="flex shrink-0 items-center gap-2">
        {entry.rewatch ? (
          <span title={getString("titles_diary_rewatch")}>
            <Repeat className="h-4 w-4 text-chrome-neutral-400" aria-label={getString("titles_diary_rewatch")} />
          </span>
        ) : null}
        {entry.rating ? <StarRating value={entry.rating} label={getString("titles_stars", starsOf(entry.rating))} size="sm" /> : null}
        <button
          type="button"
          aria-label={getString("titles_diary_options", entry.title)}
          aria-haspopup="menu"
          onClick={(event) => onMenu(event, entry)}
          className="grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <MoreVertical size={18} />
        </button>
      </div>
    </li>
  );
}

/** Every logged watch, newest first, by month; lines can be changed or taken out. */
export function DiaryView() {
  const [kind, setKind] = useState<DiaryKind>("all");
  const diary = useTitleDiary(kind);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const [menu, setMenu] = useState<{ entry: DiaryEntry; anchor: MenuAnchor } | null>(null);
  const [editing, setEditing] = useState<DiaryEntry | null>(null);

  const remove = async (entry: DiaryEntry) => {
    try {
      await removeDiaryLine(entry.id);
      diary.reload();
      await loadLibrary();
    } catch (error) {
      console.error("Failed to remove the watch", error);
      useUiStore.getState().showToast({ variant: "error", message: getString("titles_diary_save_failed") });
    }
  };
  const openMenu = (event: MouseEvent<HTMLButtonElement>, entry: DiaryEntry) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ entry, anchor: { top: rect.bottom + 4, ...alignToEnd(rect) } });
  };

  return (
    <div className="flex flex-col gap-6">
      <CategoryChips
        categories={KINDS.map((value) => getString(KIND_LABELS[value]))}
        activeCategory={getString(KIND_LABELS[kind])}
        onCategoryChange={(label) => setKind(KINDS.find((value) => getString(KIND_LABELS[value]) === label) ?? "all")}
        sticky={false}
        className="py-0"
      />
      {diary.loading ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 5 }, (_, i) => (
            <SkeletonLoader key={i} className="h-16 rounded-2xl" />
          ))}
        </div>
      ) : diary.failed && diary.entries.length === 0 ? (
        <EmptyState icon={NotebookPen} title={getString("titles_diary_failed")}>
          <Button variant="tonal" onClick={diary.reload}>
            {getString("retry")}
          </Button>
        </EmptyState>
      ) : diary.entries.length === 0 ? (
        <EmptyState icon={NotebookPen} title={getString("titles_diary_empty_title")} body={getString("titles_diary_empty_body")} />
      ) : (
        <div className="flex flex-col gap-8">
          {diaryMonths(diary.entries).map((month) => (
            <section key={month.key} className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold text-chrome-neutral-300">{monthLabel(month.start)}</h2>
              <ol className="flex flex-col gap-1">
                {month.entries.map((entry) => (
                  <DiaryRow key={entry.id} entry={entry} onMenu={openMenu} />
                ))}
              </ol>
            </section>
          ))}
          <LoadMoreRow
            hasMore={diary.hasMore}
            loading={diary.loadingMore}
            failed={diary.failed}
            onLoadMore={diary.loadMore}
            loadingText={getString("titles_diary_loading")}
            failedText={getString("titles_diary_failed")}
          />
        </div>
      )}
      {menu ? (
        <MediaMenu
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          header={{ title: menu.entry.title, subtitle: lineDetail(menu.entry), image: menu.entry.poster, imageShape: "portrait" }}
          actions={[
            { id: "edit", label: getString("titles_diary_edit"), icon: <Pencil size={18} />, onSelect: () => setEditing(menu.entry) },
            { id: "remove", label: getString("titles_diary_remove"), icon: <Trash2 size={18} />, danger: true, group: "go", onSelect: () => remove(menu.entry) },
          ]}
        />
      ) : null}
      {editing ? (
        <LogWatchDialog
          target={{ mediaId: editing.mediaId, title: editing.title, poster: editing.poster, subtitle: lineDetail(editing) }}
          editing={editing}
          onClose={() => setEditing(null)}
          onSaved={diary.reload}
        />
      ) : null}
    </div>
  );
}
