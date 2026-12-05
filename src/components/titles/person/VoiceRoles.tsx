import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Film, Loader2 } from "lucide-react";

import { matchAnilistEntry, type VoiceRole } from "../../../lib/api/titles";
import { joinIsolated } from "../../../lib/direction";
import { getString } from "../../../lib/i18n/index";
import { titlePath } from "../../../lib/titles/paths";
import { enumWords } from "../../../lib/titles/titleFacts";
import { useImageFallback } from "../../../lib/useImageFallback";
import { useUiStore } from "../../../store/useUiStore";

function Cover({ src }: { src: string | null }) {
  const image = useImageFallback([src]);
  return (
    <span className="grid aspect-[2/3] w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-container-high text-chrome-neutral-500">
      {image.src ? <img src={image.src} alt="" loading="lazy" decoding="async" onError={image.onError} className="h-full w-full object-cover" /> : <Film className="h-5 w-5" />}
    </span>
  );
}

/** A voice actor's roles from AniList; a role opens its title once TMDB is found to have it. */
export function VoiceRoles({ roles }: { roles: VoiceRole[] }) {
  const navigate = useNavigate();
  const [opening, setOpening] = useState<number | null>(null);
  if (roles.length === 0) return null;
  const open = async (role: VoiceRole) => {
    setOpening(role.anilist);
    try {
      const title = await matchAnilistEntry(role.anilist);
      if (title) navigate(titlePath(title.kind, title.tmdb));
      else useUiStore.getState().showToast({ variant: "info", message: getString("titles_not_on_tmdb") });
    } catch {
      useUiStore.getState().showToast({ variant: "error", message: getString("titles_error_generic_title") });
    } finally {
      setOpening(null);
    }
  };
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_roles_voiced")}</h2>
      <ol className="divide-y divide-outline-soft">
        {roles.map((role, index) => (
          <li key={`${role.anilist}:${role.character}:${index}`}>
            <button
              type="button"
              onClick={() => void open(role)}
              disabled={opening !== null}
              className="flex w-full items-center gap-4 rounded-lg px-2 py-2.5 text-start transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait"
            >
              <Cover src={role.cover} />
              <span className="min-w-0 flex-1">
                <span dir="auto" className="block truncate text-sm font-medium text-chrome-neutral-100">{role.title}</span>
                <span className="block truncate text-xs tabular-nums text-chrome-neutral-400">
                  {joinIsolated([role.character, enumWords(role.role), role.year ? String(role.year) : null])}
                </span>
              </span>
              {opening === role.anilist ? <Loader2 className="h-4 w-4 animate-spin text-chrome-neutral-400" /> : null}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
