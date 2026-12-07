import { CheckCheck, NotebookPen, Trash2 } from "lucide-react";

import { TRACK_STATUSES } from "../../../lib/api/titleTracker";
import type { LibraryEntry, TitleSummary } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { useTitlesStore } from "../../../store/useTitlesStore";
import type { MediaMenuAction } from "../../ui/MediaMenu";
import { STATUS_ICONS, statusLabel } from "./trackStatus";

/** The title's entry in the tracker, or null when it isn't tracked. */
export function useTrackedEntry(id: string): LibraryEntry | null {
  return useTitlesStore((s) => s.library.find((entry) => entry.id === id) ?? null);
}

/**
 * A status menu: the five statuses, then a show's "I've seen this show", logging a watch when the
 * page can, and taking the title off the list.
 */
export function useStatusActions(title: TitleSummary, onLogWatch?: () => void): MediaMenuAction[] {
  const entry = useTrackedEntry(title.id);
  const track = useTitlesStore((s) => s.track);
  const markShow = useTitlesStore((s) => s.markShow);
  const toggleSaved = useTitlesStore((s) => s.toggleSaved);
  const actions: MediaMenuAction[] = TRACK_STATUSES.map((status) => {
    const Icon = STATUS_ICONS[status];
    return {
      id: `status-${status}`,
      label: statusLabel(status),
      icon: <Icon size={18} />,
      group: "library",
      active: entry?.status === status,
      onSelect: () => (entry?.status === status ? undefined : track(title, { type: "status", status })),
    };
  });
  if (title.kind === "tv" && entry?.status !== "completed") {
    actions.push({
      id: "seen-show",
      label: getString("titles_seen_show"),
      icon: <CheckCheck size={18} />,
      group: "go",
      onSelect: () => markShow(title.tmdb, null),
    });
  }
  if (onLogWatch) {
    actions.push({ id: "log-watch", label: getString("titles_log_watch"), icon: <NotebookPen size={18} />, group: "go", onSelect: onLogWatch });
  }
  if (entry) {
    actions.push({
      id: "untrack",
      label: getString("titles_untrack"),
      icon: <Trash2 size={18} />,
      group: "feed",
      danger: true,
      onSelect: () => toggleSaved(title),
    });
  }
  return actions;
}
