interface GlyphProps {
  className?: string;
}

const joined = { strokeWidth: 2.2, strokeLinejoin: "round" as const };

/** The transport symbols of the iPhone's own players: solid, with softly rounded corners. */
export function BackwardGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" aria-hidden="true" className={className} {...joined}>
      <path d="M21 7v10l-8-5zM11.5 7v10l-8-5z" />
    </svg>
  );
}

export function ForwardGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" aria-hidden="true" className={className} {...joined}>
      <path d="M3 7v10l8-5zM12.5 7v10l8-5z" />
    </svg>
  );
}

export function PlayGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" aria-hidden="true" className={className} {...joined}>
      <path d="M7 5v14l12-7z" />
    </svg>
  );
}

export function PauseGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <rect x="5" y="4" width="5" height="16" rx="1.5" />
      <rect x="14" y="4" width="5" height="16" rx="1.5" />
    </svg>
  );
}
