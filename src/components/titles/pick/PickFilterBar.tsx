import type { TitleGenre, TitleKind } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { runtimeChoices, type PickFilters } from "../../../lib/titles/pickForMe";
import { Chip } from "../../ui/Chip";
import { Select } from "../../ui/Select";

interface PickFilterBarProps {
  filters: PickFilters;
  onChange: (next: PickFilters) => void;
  genres: TitleGenre[];
  decades: number[];
  /** Tapping My services with none chosen asks for them first (Q10). */
  onMyServices: () => void;
}

function runtimeLabel(kind: TitleKind | null, minutes: number): string {
  if (kind === "tv") return getString("titles_pick_episodes_under", minutes);
  return minutes % 60 === 0 ? getString("titles_pick_under_hours", minutes / 60) : getString("titles_pick_under_minutes", minutes);
}

/** Kind, runtime, genre, services and decade for Pick for me. */
export function PickFilterBar({ filters, onChange, genres, decades, onMyServices }: PickFilterBarProps) {
  const set = (patch: Partial<PickFilters>) => onChange({ ...filters, ...patch });
  const kinds: { kind: TitleKind; label: string }[] = [
    { kind: "movie", label: getString("titles_pick_movies") },
    { kind: "tv", label: getString("titles_pick_shows") },
  ];
  const shownGenres = genres.filter((g) => (filters.kind === "movie" ? g.movie : filters.kind === "tv" ? g.tv : true));
  return (
    <div className="flex flex-wrap items-center gap-2">
      {kinds.map(({ kind, label }) => (
        <Chip
          key={kind}
          type="button"
          active={filters.kind === kind}
          aria-pressed={filters.kind === kind}
          // The runtime choices change with the kind, so a chosen one is cleared.
          onClick={() => set({ kind: filters.kind === kind ? null : kind, maxRuntime: null })}
        >
          {label}
        </Chip>
      ))}
      {runtimeChoices(filters.kind).map((minutes) => (
        <Chip
          key={minutes}
          type="button"
          active={filters.maxRuntime === minutes}
          aria-pressed={filters.maxRuntime === minutes}
          onClick={() => set({ maxRuntime: filters.maxRuntime === minutes ? null : minutes })}
        >
          {runtimeLabel(filters.kind, minutes)}
        </Chip>
      ))}
      <Chip type="button" active={filters.myServices} aria-pressed={filters.myServices} onClick={onMyServices}>
        {getString("titles_services_title")}
      </Chip>
      <Select
        value={filters.genre === null ? "" : String(filters.genre)}
        onChange={(value) => set({ genre: value ? Number(value) : null })}
        options={[{ value: "", label: getString("titles_pick_any_genre") }, ...shownGenres.map((g) => ({ value: String(g.id), label: g.name }))]}
        className="w-40"
      />
      <Select
        value={filters.decade === null ? "" : String(filters.decade)}
        onChange={(value) => set({ decade: value ? Number(value) : null })}
        options={[{ value: "", label: getString("titles_pick_any_year") }, ...decades.map((d) => ({ value: String(d), label: getString("titles_pick_decade", d) }))]}
        className="w-36"
      />
    </div>
  );
}
