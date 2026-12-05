import type { ReactNode } from "react";
import { EyeOff } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { useSpoilerStore } from "../../store/useSpoilerStore";

/** Over a still or thumbnail that would give an episode away: a heavy blur with a closed eye. */
export function SpoilerCover({ hidden }: { hidden: boolean }) {
  if (!hidden) return null;
  return (
    <span className="pointer-events-none absolute inset-0 grid place-items-center bg-chrome-black/30 text-chrome-white/80 backdrop-blur-xl" aria-hidden="true">
      <EyeOff size={18} />
    </span>
  );
}

/**
 * An episode's title or description, blurred while `hidden`; a click shows that episode for the
 * rest of the session. Only for places that aren't themselves a button.
 */
export function SpoilerText({ id, hidden, children, className = "" }: { id: string; hidden: boolean; children: ReactNode; className?: string }) {
  const reveal = useSpoilerStore((s) => s.reveal);
  if (!hidden) return <>{children}</>;
  return (
    <button
      type="button"
      onClick={() => reveal(id)}
      aria-label={getString("titles_spoiler_reveal")}
      title={getString("titles_spoiler_reveal")}
      className={`block max-w-full rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${className}`}
    >
      <span aria-hidden="true" className="pointer-events-none block select-none blur-sm">
        {children}
      </span>
    </button>
  );
}
