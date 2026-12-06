import { Bookmark, CircleCheck, CircleOff, Eye, Pause, type LucideIcon } from "lucide-react";

import type { TrackStatus } from "../../../lib/api/titleTracker";
import { getString } from "../../../lib/i18n/index";

export const STATUS_ICONS: Record<TrackStatus, LucideIcon> = {
  watching: Eye,
  plan: Bookmark,
  paused: Pause,
  dropped: CircleOff,
  completed: CircleCheck,
};

const LABELS = {
  watching: "titles_status_watching",
  plan: "titles_status_plan",
  paused: "titles_status_paused",
  dropped: "titles_status_dropped",
  completed: "titles_status_completed",
} as const;

export function statusLabel(status: TrackStatus): string {
  return getString(LABELS[status]);
}
