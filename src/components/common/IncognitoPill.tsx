import { HatGlasses, X } from "lucide-react";
import { getString } from "../../lib/i18n/index";
import { stopPrivatePlay, useIsPrivatePlay, type PlaySurface } from "../../store/usePrivatePlayStore";

/** Says that nothing about the item playing is saved, with a button to turn that off. */
export function IncognitoPill({ surface, id, canTurnOff = true }: { surface: PlaySurface; id: string; canTurnOff?: boolean }) {
  if (!useIsPrivatePlay(surface, id)) return null;
  return (
    <span
      title={getString("incognito_hint")}
      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-surface-container-high ps-2.5 pe-1 text-xs font-medium text-chrome-neutral-200"
    >
      <HatGlasses aria-hidden className="h-4 w-4" />
      <span className={canTurnOff ? "" : "pe-1.5"}>{getString("incognito_label")}</span>
      {canTurnOff && (
        <button
          type="button"
          aria-label={getString("incognito_turn_off")}
          title={getString("incognito_turn_off")}
          onClick={() => stopPrivatePlay(surface, id)}
          className="grid h-5 w-5 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-highest hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </span>
  );
}
