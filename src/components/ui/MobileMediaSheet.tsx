import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Info, X } from "lucide-react";
import { getString } from "../../lib/i18n/index";
import { isNativeGlassEnabled } from "../../lib/nativeGlass";
import { cardMenuSections } from "./cardMenu";
import { GlassCardMenu } from "./GlassCardMenu";
import type { MediaMenuAction, MediaMenuGroup, MediaMenuHeader } from "./MediaMenu";

const GROUP_ORDER: MediaMenuGroup[] = ["library", "go", "feed"];
const MAX_TILES = 4;

const posterSizes = {
  landscape: "h-11 w-20",
  square: "h-12 w-12",
  portrait: "h-14 w-9",
};

interface MobileMediaSheetProps {
  onClose: () => void;
  actions: MediaMenuAction[];
  header?: MediaMenuHeader;
  note?: { title: string; body: ReactNode } | null;
  groupLabels?: Partial<Record<MediaMenuGroup, string>>;
}

/**
 * A card's menu on phones and tablets: the system's Liquid Glass menu under the lifted card on iOS,
 * and a sheet from the bottom elsewhere or where a menu can't hold what it says.
 */
export function MobileMediaSheet(props: MobileMediaSheetProps) {
  const [unavailable, setUnavailable] = useState(false);
  const { actions, header, note, groupLabels, onClose } = props;
  const sections = useMemo(
    () => (note && typeof note.body !== "string" ? null : cardMenuSections(actions, groupLabels, note as { title: string; body: string } | null)),
    [actions, groupLabels, note],
  );
  if (isNativeGlassEnabled() && header && sections && !unavailable) {
    return <GlassCardMenu header={header} sections={sections} onClose={onClose} onUnavailable={() => setUnavailable(true)} />;
  }
  return <BottomMediaSheet {...props} />;
}

/**
 * Full-width mobile bottom sheet for all 3-dot card/context menus (`MediaMenu`), replacing the
 * narrow desktop popover that otherwise collides with the iOS status bar, Liquid Glass top bar,
 * and floating bottom tab bar.
 */
function BottomMediaSheet({ onClose, actions, header, note, groupLabels }: MobileMediaSheetProps) {
  const tiles = actions.filter((action) => action.group === "quick").slice(0, MAX_TILES);
  const groups = GROUP_ORDER
    .map((group) => actions.filter((action) => (action.group ?? "library") === group))
    .filter((group) => group.length > 0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const select = (action: MediaMenuAction) => {
    onClose();
    void action.onSelect();
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      data-flow-overlay="true"
      className="fixed inset-0 z-[135] flex flex-col justify-end bg-chrome-black/60 backdrop-blur-[2px]"
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={header?.title ?? getString("more_options")}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-outline-soft bg-surface-container text-chrome-neutral-100 shadow-2xl"
      >
        {/* Drag pill handle */}
        <div className="flex shrink-0 justify-center pt-2.5 pb-1">
          <div className="h-1 w-10 rounded-full bg-chrome-neutral-500/70" />
        </div>

        {/* Header */}
        <div className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-1">
          {header?.image ? (
            <img
              src={header.image}
              alt=""
              className={`shrink-0 rounded-lg bg-surface-container-high object-cover ${posterSizes[header.imageShape ?? "landscape"]}`}
            />
          ) : null}
          <div className="min-w-0 flex-1">
            {header?.title ? (
              <p dir="auto" className="line-clamp-2 text-[15px] font-semibold leading-snug text-chrome-neutral-100">
                {header.title}
              </p>
            ) : null}
            {header?.subtitle ? (
              <p dir="auto" className="mt-0.5 truncate text-xs text-chrome-neutral-400">
                {header.subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label={getString("close")}
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-container-high text-chrome-neutral-200 active:scale-90"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
          <div className="flex flex-col gap-3">
            {/* Quick action tiles */}
            {tiles.length > 0 && (
              <div
                className={`grid gap-2 ${
                  tiles.length >= 4 ? "grid-cols-4" : tiles.length === 3 ? "grid-cols-3" : "grid-cols-2"
                }`}
              >
                {tiles.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    onClick={() => select(action)}
                    className="flex min-h-[66px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-surface-container-high px-1 py-2.5 text-[11px] font-medium leading-tight text-chrome-neutral-100 active:scale-95 active:bg-surface-container-highest"
                  >
                    <span
                      className={`grid h-6 w-6 place-items-center ${
                        action.active ? "text-[var(--color-primary)]" : "text-chrome-neutral-200"
                      }`}
                    >
                      {action.icon}
                    </span>
                    <span className="line-clamp-1 max-w-full">{action.tileLabel ?? action.label}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Grouped action cards */}
            {groups.map((group, groupIndex) => {
              const groupKey = group[0]?.group;
              const groupHeading = groupKey ? groupLabels?.[groupKey] : undefined;
              return (
                <div key={groupKey ?? groupIndex} className="flex flex-col gap-1">
                  {groupHeading && (
                    <div className="px-1 text-xs font-semibold tracking-wide text-chrome-neutral-400">
                      {groupHeading}
                    </div>
                  )}
                  <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/50">
                    {group.map((action) => (
                      <button
                        key={action.id}
                        type="button"
                        role={action.choice ? "menuitemradio" : "menuitem"}
                        aria-checked={action.choice ? Boolean(action.active) : undefined}
                        onClick={() => select(action)}
                        className={`flex min-h-[50px] w-full items-center gap-3.5 px-4 py-3 text-start text-[15px] font-medium active:bg-surface-container-highest ${
                          action.danger ? "text-chrome-red-400" : "text-chrome-neutral-100"
                        }`}
                      >
                        <span
                          className={`grid h-5 w-5 shrink-0 place-items-center ${
                            action.danger ? "text-chrome-red-400" : "text-chrome-neutral-300"
                          }`}
                        >
                          {action.icon}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{action.label}</span>
                        {action.active ? <Check className="h-5 w-5 shrink-0 text-[var(--color-primary)]" /> : null}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}

            {/* Why you see this / note */}
            {note && (
              <div className="flex items-start gap-3 rounded-2xl bg-surface-container-high px-4 py-3 text-xs text-chrome-neutral-400">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-chrome-neutral-300" />
                <div className="min-w-0 flex-1">
                  <div dir="auto" className="font-semibold text-chrome-neutral-200">
                    {note.title}
                  </div>
                  <div className="mt-0.5 leading-relaxed">{note.body}</div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
