import { Check, CircleCheck } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { Button } from "../ui/Button";

/** A title page's round, icon-only action; its name shows as a tooltip. */
export const ICON_ACTION = "w-10 shrink-0 !px-0 focus-visible:ring-2 focus-visible:ring-primary";

interface WatchedButtonProps {
  watched: boolean;
  onToggle: () => void;
  label?: { on: string; off: string };
  /** Once watched, only a gold check, so it doesn't repeat the status button's "Completed" beside it. */
  compact?: boolean;
}

export function WatchedButton({ watched, onToggle, label, compact = false }: WatchedButtonProps) {
  const text = watched ? (label?.on ?? getString("titles_watched")) : (label?.off ?? getString("titles_mark_watched"));
  if (compact && watched) {
    const unmark = getString("titles_mark_unwatched");
    return (
      <Button type="button" variant="tonal" aria-pressed aria-label={unmark} title={unmark} onClick={onToggle} className={ICON_ACTION}>
        <CircleCheck size={18} className="text-primary" />
      </Button>
    );
  }
  return (
    <Button
      type="button"
      variant="tonal"
      aria-pressed={watched}
      onClick={onToggle}
      className="focus-visible:ring-2 focus-visible:ring-primary"
    >
      {watched ? <CircleCheck size={16} className="text-primary" /> : <Check size={16} />}
      {text}
    </Button>
  );
}
