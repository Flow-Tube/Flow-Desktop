import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isRtl } from '../../lib/direction';

const WIDTH = 256;
const MARGIN = 8;
const GAP = 6;

interface HoverCardProps {
  /** What the card hangs under. */
  anchor: DOMRect;
  image?: string;
  onImageError?: () => void;
  icon: ReactNode;
  title: string;
  subtitle?: string | null;
}

/** The full title and a picture under what the pointer rests on. It never takes the pointer itself. */
export function HoverCard({ anchor, image, onImageError, icon, title, subtitle }: HoverCardProps) {
  const start = isRtl() ? anchor.right - WIDTH : anchor.left;
  const left = Math.max(MARGIN, Math.min(start, window.innerWidth - WIDTH - MARGIN));
  return createPortal(
    <div
      role="tooltip"
      style={{ top: anchor.bottom + GAP, left, width: WIDTH }}
      className="pointer-events-none fixed z-[110] rounded-lg border border-outline-soft bg-surface-container-high p-1.5 text-sm"
    >
      <div className="flex items-start gap-2 px-1.5 py-1">
        {!image && <span className="shrink-0 text-chrome-neutral-300 *:h-5 *:w-5">{icon}</span>}
        <div className="min-w-0">
          <p dir="auto" className="line-clamp-3 break-words font-medium leading-snug text-chrome-neutral-100">{title}</p>
          {subtitle && <p dir="auto" className="mt-0.5 truncate text-xs text-chrome-neutral-400">{subtitle}</p>}
        </div>
      </div>
      {image && (
        <img src={image} alt="" onError={onImageError} className="mt-1.5 aspect-video w-full rounded-md bg-surface-container object-cover object-top" />
      )}
    </div>,
    document.body,
  );
}
