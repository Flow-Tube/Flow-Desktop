import { useState } from "react";
import { Speaker } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { usePlayOnAvailable, useRemoteActive } from "../../lib/live/usePlayOn";
import { AnchoredPortalMenu, type MenuAnchor } from "../ui/AnchoredPortalMenu";
import { PlayOnPopover } from "./PlayOnPopover";
import { alignToEnd } from "../../lib/direction";
import { DOCK_MENU_TRIGGER } from "../music/dock/DockMenu";

interface PlayOnButtonProps {
  className: string;
  iconSize?: number;
  /** In the mini player the list hangs above the bar with the dock's other menus, which the dock draws. */
  dock?: { open: boolean; onToggle: () => void };
}

/** The devices button of a player bar; hidden while no other device can be reached. */
export function PlayOnButton({ className, iconSize = 18, dock }: PlayOnButtonProps) {
  const available = usePlayOnAvailable();
  const remote = useRemoteActive();
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);

  if (!available) return null;
  const open = dock ? dock.open : anchor !== null;
  return (
    <>
      <button
        type="button"
        {...(dock ? DOCK_MENU_TRIGGER : {})}
        data-sheet-drag-ignore
        aria-label={getString("play_on_title")}
        aria-expanded={open}
        // The open list closes on any outside press; this keeps that press from reopening it through the click.
        onMouseDown={(event) => {
          if (anchor) event.stopPropagation();
        }}
        onClick={(event) => {
          if (dock) {
            dock.onToggle();
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          setAnchor(anchor ? null : { top: rect.bottom + 12, ...alignToEnd(rect), flipBottom: rect.top - 12 });
        }}
        className={`${className} ${open || remote ? "text-[var(--color-primary)]" : ""}`}
      >
        <Speaker style={{ width: iconSize, height: iconSize }} />
      </button>
      {anchor && (
        <AnchoredPortalMenu anchor={anchor} onClose={() => setAnchor(null)} closeOnScroll={false} className="z-[70]">
          <PlayOnPopover onClose={() => setAnchor(null)} />
        </AnchoredPortalMenu>
      )}
    </>
  );
}
