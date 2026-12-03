import { EyeOff } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { Chip } from "../ui/Chip";

/** The Hide watched switch where rows of titles are browsed: the home page and See all lists. */
export function HideWatchedChip({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Chip active={on} aria-pressed={on} onClick={() => onChange(!on)} className="shrink-0 gap-1.5">
      <EyeOff size={14} />
      {getString("titles_hide_watched")}
    </Chip>
  );
}
