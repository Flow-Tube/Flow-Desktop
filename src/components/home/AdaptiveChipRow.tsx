import { useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Compass } from "lucide-react";
import { getString } from "../../lib/i18n/index";
import { useScrollContainer } from "../../lib/useScrollContainer";
import { useEnterAlways } from "../../lib/adaptive/useEnterAlways";
import { isNativeGlassEnabled } from "../../lib/nativeGlass";
import type { HomeChipOption } from "./HomeChipRow";

const ROW_HEIGHT = 48;

/**
 * The chips above Home's feed: a 48-high row with a leading Explore shortcut (moved up from the
 * bottom bar, matching YouTube) followed by All, Music, Science, and category chips. On iOS Liquid
 * Glass, the row scrolls naturally beneath the floating top bar so WebKit never double-offsets
 * `position: sticky` inside the top-padded `<main>` scroller.
 */
export function AdaptiveChipRow({
  chips,
  selected,
  onSelect,
}: {
  chips: HomeChipOption[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  const navigate = useNavigate();
  const scroller = useScrollContainer();
  const rowRef = useRef<HTMLDivElement>(null);
  const nativeGlass = isNativeGlassEnabled();
  useEnterAlways(scroller, rowRef, ROW_HEIGHT, !nativeGlass);

  return (
    <div
      ref={rowRef}
      className={
        nativeGlass
          ? "relative z-20 -mb-px"
          : "sticky top-0 z-20 -mb-px bg-background will-change-transform"
      }
    >
      <div
        role="tablist"
        className="flex h-12 items-center gap-2 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <button
          type="button"
          onClick={() => navigate("/explore")}
          aria-label={getString("sidebar_explore")}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-surface-container/80 px-3.5 text-sm font-medium text-chrome-neutral-100 ring-1 ring-inset ring-chrome-neutral-700/60 transition-colors duration-200 active:bg-chrome-neutral-800"
        >
          <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{getString("sidebar_explore")}</span>
        </button>
        {chips.map((chip) => {
          const active = chip.key === selected;
          return (
            <button
              key={chip.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(chip.key)}
              className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors duration-200 ${
                active
                  ? "bg-surface-container-highest text-chrome-neutral-100"
                  : "bg-surface-container/80 text-chrome-neutral-200 ring-1 ring-inset ring-chrome-neutral-700/60 active:bg-chrome-neutral-800"
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
