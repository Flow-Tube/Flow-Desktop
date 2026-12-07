import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Star } from "lucide-react";

interface StarRatingProps {
  /** 1 to 10, half stars on five; null when not rated. */
  value: number | null;
  /** Leave out for a read-only rating. A click on the current value clears it. */
  onChange?: (value: number | null) => void;
  /** Names the control for screen readers. */
  label: string;
  /** What the value reads as, such as "4.5 stars". */
  valueText?: string;
  size?: "sm" | "md";
  /** On artwork, where the empty stars need to show against the picture. */
  onMedia?: boolean;
  /** Inside a filled button-like pill, where neither the page's nor the artwork's tone reads. */
  onPill?: boolean;
}

const STARS = [1, 2, 3, 4, 5];

/** How much of star `n` (1 to 5) a 1 to 10 value fills: 0, half or all. */
function fillOf(value: number, n: number): 0 | 0.5 | 1 {
  const halves = value - (n - 1) * 2;
  return halves >= 2 ? 1 : halves === 1 ? 0.5 : 0;
}

/** The value under the pointer over the stars' own box: halves of each star, left to right. */
export function valueAtPointer(clientX: number, stars: { left: number; width: number }): number {
  const share = (clientX - stars.left) / Math.max(1, stars.width);
  return Math.min(10, Math.max(1, Math.ceil(share * 10)));
}

/**
 * Five stars with halves, like Letterboxd. Stars stay left to right in every language, as a meter
 * does. Arrow keys move by half a star, Home and Delete clear it.
 */
export function StarRating({ value, onChange, label, valueText, size = "md", onMedia = false, onPill = false }: StarRatingProps) {
  const [hover, setHover] = useState<number | null>(null);
  // Measured on the stars, not the control, which a column layout may stretch.
  const starsRef = useRef<HTMLSpanElement>(null);
  const valueAt = (event: MouseEvent<HTMLElement>) =>
    valueAtPointer(event.clientX, (starsRef.current ?? event.currentTarget).getBoundingClientRect());
  const shown = hover ?? value ?? 0;
  const icon = size === "sm" ? "h-3.5 w-3.5" : "h-5 w-5";
  const empty = onPill ? "text-chrome-neutral-500" : onMedia ? "text-chrome-white/40" : "text-chrome-neutral-700";
  const stars = (
    <span ref={starsRef} className="flex items-center gap-0.5" aria-hidden="true">
      {STARS.map((n) => {
        const fill = fillOf(shown, n);
        return (
          <span key={n} className={`relative ${icon}`}>
            <Star className={`absolute inset-0 ${icon} ${empty}`} />
            {fill > 0 ? (
              <span className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: fill === 1 ? "100%" : "50%" }}>
                <Star className={`${icon} text-primary`} fill="currentColor" />
              </span>
            ) : null}
          </span>
        );
      })}
    </span>
  );

  if (!onChange) {
    return value ? (
      <span dir="ltr" role="img" aria-label={valueText ?? label} className="inline-flex">
        {stars}
      </span>
    ) : null;
  }

  const set = (next: number | null) => onChange(next === value ? null : next);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = value ?? 0;
    const next =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? Math.min(10, current + 1)
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? Math.max(1, current - 1)
          : event.key === "End"
            ? 10
            : undefined;
    if (next !== undefined) {
      event.preventDefault();
      onChange(next);
    } else if (event.key === "Home" || event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      onChange(null);
    }
  };

  return (
    <div
      dir="ltr"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={10}
      aria-valuenow={value ?? 0}
      aria-valuetext={valueText}
      onKeyDown={onKeyDown}
      onPointerMove={(event) => setHover(valueAt(event))}
      onPointerLeave={() => setHover(null)}
      onClick={(event) => set(valueAt(event))}
      className="inline-flex w-fit self-start cursor-pointer rounded-md p-0.5 transition-opacity duration-200 ease-out hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {stars}
    </div>
  );
}
