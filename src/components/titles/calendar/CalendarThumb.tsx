import type { CalendarEvent } from "../../../lib/api/titles";
import { useImageFallback } from "../../../lib/useImageFallback";

/** A small poster; the viewer's own titles wear an accent ring. */
export function CalendarThumb({ event, className = "" }: { event: CalendarEvent; className?: string }) {
  const { src, onError } = useImageFallback([event.title.poster]);
  return (
    <span
      className={`relative block aspect-[2/3] shrink-0 overflow-hidden rounded-md bg-surface-container-high ${event.mine ? "ring-2 ring-primary" : ""} ${className}`}
    >
      {src ? <img src={src} alt="" loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" /> : null}
    </span>
  );
}
