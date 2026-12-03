import { Bell, BellRing } from "lucide-react";

import type { MovieDetails, ShowDetails, TitleSummary } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { SETTINGS } from "../../../lib/settings/schema";
import { dayKey } from "../../../lib/titles/calendar";
import { canRemind, reminds } from "../../../lib/titles/reminders";
import { useAppSettingsStore } from "../../../store/useAppSettingsStore";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { useUiStore } from "../../../store/useUiStore";
import { Button } from "../../ui/Button";
import { ICON_ACTION } from "../TitleActions";
import { useTrackedEntry } from "./useStatusActions";

/** "Remind me" for a show's new episodes or a movie's release; a notification comes when they're out. */
export function RemindButton({ title, details }: { title: TitleSummary; details: { show: ShowDetails } | { movie: MovieDetails } }) {
  const entry = useTrackedEntry(title.id);
  const track = useTitlesStore((s) => s.track);
  const notificationsOn = useAppSettingsStore((s) => s.values[SETTINGS.NOTIFICATIONS_ENABLED] !== "false");
  const on = reminds(entry);
  if (!canRemind(details, on, dayKey(new Date()))) return null;

  const toggle = () => {
    void track(title, { type: "remind", remind: !on });
    const message = on
      ? getString("titles_remind_off")
      : !notificationsOn
        ? getString("titles_remind_needs_notifications")
        : getString("show" in details ? "titles_remind_show_on" : "titles_remind_movie_on");
    useUiStore.getState().showToast({ message });
  };
  const label = getString(on ? "titles_reminding" : "titles_remind_me");
  return (
    <Button type="button" variant="tonal" aria-pressed={on} aria-label={label} title={label} onClick={toggle} className={ICON_ACTION}>
      {on ? <BellRing size={18} className="text-primary" /> : <Bell size={18} />}
    </Button>
  );
}
