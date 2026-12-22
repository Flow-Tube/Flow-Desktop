import { ChevronDown } from "lucide-react";

import { getString } from "../../lib/i18n/index";

interface GroupToggleProps {
  name: string;
  open: boolean;
  /** Also shows the group's channels, as in the side rail. */
  contents?: boolean;
  onToggle: () => void;
}

/** Shows or hides what is inside a group. */
export function GroupToggle({ name, open, contents = false, onToggle }: GroupToggleProps) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={getString(
        contents
          ? open ? "subscriptions_groups_hide_contents" : "subscriptions_groups_show_contents"
          : open ? "subscriptions_groups_hide_subgroups" : "subscriptions_groups_show_subgroups",
        name,
      )}
      onClick={onToggle}
      className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <ChevronDown size={15} className={`transition-transform duration-200 ease-out ${open ? "" : "-rotate-90 rtl:rotate-90"}`} />
    </button>
  );
}
