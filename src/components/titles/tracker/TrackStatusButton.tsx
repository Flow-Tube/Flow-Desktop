import { useState, type MouseEvent } from "react";
import { BookmarkPlus, ChevronDown } from "lucide-react";

import type { TitleSummary } from "../../../lib/api/titles";
import { alignToStart } from "../../../lib/direction";
import { getString } from "../../../lib/i18n/index";
import type { MenuAnchor } from "../../ui/AnchoredPortalMenu";
import { Button } from "../../ui/Button";
import { MediaMenu, type MediaMenuAction } from "../../ui/MediaMenu";
import { STATUS_ICONS, statusLabel } from "./trackStatus";
import { useStatusActions, useTrackedEntry } from "./useStatusActions";
import { usePoster } from "../../../lib/titles/posters";

interface TrackStatusButtonProps {
  title: TitleSummary;
  onLogWatch?: () => void;
  /** Rows after the status ones, such as Change poster on the title's page. */
  extraActions?: MediaMenuAction[];
  /** Only the status icon, named for screen readers and on hover. */
  iconOnly?: boolean;
  className?: string;
}

/** The title's status, which opens the status menu; Add to list while it isn't tracked. */
export function TrackStatusButton({ title, onLogWatch, extraActions, iconOnly = false, className = "" }: TrackStatusButtonProps) {
  const entry = useTrackedEntry(title.id);
  const statusActions = useStatusActions(title, onLogWatch);
  const actions = extraActions ? [...statusActions, ...extraActions] : statusActions;
  const poster = usePoster(title.kind, title.tmdb, title.poster);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const Icon = entry ? STATUS_ICONS[entry.status] : BookmarkPlus;
  const label = entry ? statusLabel(entry.status) : getString("titles_add_to_list");
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setAnchor((current) => (current ? null : { top: rect.bottom + 4, ...alignToStart(rect) }));
  };
  return (
    <>
      <Button
        type="button"
        variant="tonal"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={open}
        aria-label={iconOnly ? label : undefined}
        title={iconOnly ? label : undefined}
        className={`focus-visible:ring-2 focus-visible:ring-primary ${iconOnly ? "w-10 px-0" : ""} ${className}`}
      >
        <Icon size={iconOnly ? 18 : 16} className={`shrink-0 ${entry ? "text-primary" : ""}`} />
        {iconOnly ? null : (
          <>
            {label}
            <ChevronDown size={16} />
          </>
        )}
      </Button>
      {anchor ? <MediaMenu anchor={anchor} onClose={() => setAnchor(null)} header={{ title: title.title, image: poster, imageShape: "portrait" }} actions={actions} /> : null}
    </>
  );
}
