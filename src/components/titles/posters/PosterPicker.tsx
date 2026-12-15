import { useState } from "react";
import { CircleCheck, Film, RotateCcw } from "lucide-react";

import type { PosterChoice } from "../../../lib/api/titles";
import { getPosterChoices } from "../../../lib/api/titles";
import { APP_LOCALE, getString } from "../../../lib/i18n/index";
import { useTitleQuery } from "../../../lib/titles/useTitleQuery";
import { useImageFallback } from "../../../lib/useImageFallback";
import { posterKey, useTitlePostersStore, type PosterTarget } from "../../../store/useTitlePostersStore";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { InfoDialog } from "../../ui/InfoDialog";
import { SkeletonLoader } from "../../ui/SkeletonLoader";
import { TitlesError } from "../TitleStates";

type Filter = "all" | "mine" | "en" | "none";

const myLanguage = () => APP_LOCALE.split("-")[0]!.toLowerCase();

function matches(choice: PosterChoice, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "none") return choice.language === null;
  return choice.language === (filter === "en" ? "en" : myLanguage());
}

/** The file name both a picked URL and TMDB's own poster end with. */
const pathOf = (url: string | null) => url?.slice(url.lastIndexOf("/")) ?? null;

function Choice({ choice, current, onPick }: { choice: PosterChoice; current: boolean; onPick: () => void }) {
  const { src, onError } = useImageFallback([choice.url]);
  return (
    <button
      type="button"
      aria-pressed={current}
      onClick={onPick}
      className={`relative aspect-[2/3] overflow-hidden rounded-xl bg-surface-container-high transition-opacity duration-200 ease-out hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${current ? "ring-2 ring-primary" : ""}`}
    >
      {src ? <img src={src} alt="" loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" /> : <Film className="m-auto h-8 w-8 text-chrome-neutral-500" />}
      {current ? <CircleCheck size={22} className="absolute end-2 top-2 rounded-full bg-chrome-black/70 text-primary" /> : null}
    </button>
  );
}

/** Every poster TMDB has for a title, to show one of them in its place everywhere in this profile. */
function PosterPicker({ target, onClose }: { target: PosterTarget; onClose: () => void }) {
  const choices = useTitleQuery(`posters:${posterKey(target.kind, target.tmdb)}`, () => getPosterChoices(target.kind, target.tmdb));
  const picked = useTitlePostersStore((s) => s.picked[posterKey(target.kind, target.tmdb)] ?? null);
  const pick = useTitlePostersStore((s) => s.pick);
  const [filter, setFilter] = useState<Filter>("all");
  const current = pathOf(picked ?? target.poster);
  const all = choices.data ?? [];
  const filters: Filter[] = myLanguage() === "en" ? ["all", "en", "none"] : ["all", "mine", "en", "none"];
  const label = (value: Filter) =>
    value === "all"
      ? getString("titles_posters_all")
      : value === "none"
        ? getString("titles_posters_no_text")
        : value === "en"
          ? getString("titles_posters_english")
          : getString("titles_posters_mine");
  const shown = all.filter((choice) => matches(choice, filter));

  return (
    <InfoDialog title={getString("titles_change_poster")} closeLabel={getString("close")} onClose={onClose} wide>
      <p dir="auto" className="-mt-2 mb-3 line-clamp-1 text-sm text-chrome-neutral-400">
        {target.title}
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {filters.map((value) => (
          <Chip key={value} active={filter === value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
            {label(value)}
          </Chip>
        ))}
        <Button type="button" variant="tonal" disabled={picked === null} onClick={() => void pick(target, null)} className="ms-auto focus-visible:ring-2 focus-visible:ring-primary">
          <RotateCcw size={16} />
          {getString("titles_posters_reset")}
        </Button>
      </div>
      {/* Room inside the scroll area, so a tile's outline isn't clipped along its edges. */}
      <div className="-m-1 max-h-[60vh] overflow-y-auto p-1 pe-2">
        {choices.error && !choices.data ? (
          <TitlesError error={choices.error} onRetry={choices.reload} onLeave={onClose} />
        ) : !choices.data ? (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5" aria-busy="true">
            {Array.from({ length: 10 }, (_, i) => (
              <SkeletonLoader key={i} className="aspect-[2/3] rounded-xl" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <p className="px-2 py-8 text-center text-sm text-chrome-neutral-400">{getString("titles_posters_none")}</p>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
            {shown.map((choice) => (
              <Choice key={choice.path} choice={choice} current={choice.path === current} onPick={() => void pick(target, choice)} />
            ))}
          </div>
        )}
      </div>
    </InfoDialog>
  );
}

export function PosterPickerHost() {
  const picking = useTitlePostersStore((s) => s.picking);
  const closePicker = useTitlePostersStore((s) => s.closePicker);
  return picking ? <PosterPicker target={picking} onClose={closePicker} /> : null;
}
