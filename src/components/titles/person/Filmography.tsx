import { useMemo, useState } from "react";

import type { PersonCredit } from "../../../lib/api/titles";
import { joinIsolated } from "../../../lib/direction";
import { getPlural, getString } from "../../../lib/i18n/index";
import { creditsByYear, type FilmKind } from "../../../lib/titles/filmography";
import { departmentLabel } from "../../../lib/titles/personFacts";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { Chip } from "../../ui/Chip";
import { ShelfScroller } from "../../ui/ShelfScroller";
import { TitlePosterCard, posterId } from "../TitlePosterCard";

const KINDS: Array<{ id: FilmKind; label: "titles_filter_all" | "titles_filter_movies" | "titles_filter_shows" }> = [
  { id: "all", label: "titles_filter_all" },
  { id: "movie", label: "titles_filter_movies" },
  { id: "tv", label: "titles_filter_shows" },
];

function caption(credit: PersonCredit): string | null {
  return joinIsolated([credit.role || null, credit.episodes ? getPlural("titles_episodes_count", credit.episodes) : null]) || null;
}

/** Everything they worked on as a timeline: each year beside a row of its posters. */
export function Filmography({ credits, initial }: { credits: PersonCredit[]; initial: string }) {
  const departments = useMemo(() => {
    const counts = new Map<string, number>();
    for (const credit of credits) counts.set(credit.department, (counts.get(credit.department) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([department]) => department);
  }, [credits]);
  const [picked, setPicked] = useState<string | null>(null);
  const [kind, setKind] = useState<FilmKind>("all");
  const department = picked ?? (departments.includes(initial) ? initial : departments[0]) ?? "";
  const years = useMemo(() => creditsByYear(credits, department, kind), [credits, department, kind]);
  const library = useTitlesStore((s) => s.library);
  const saved = useMemo(() => new Set(library.map(posterId)), [library]);
  if (credits.length === 0) return null;

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_filmography")}</h2>
      <div className="flex flex-wrap items-center gap-2">
        {KINDS.map((k) => (
          <Chip key={k.id} active={k.id === kind} aria-pressed={k.id === kind} onClick={() => setKind(k.id)}>
            {getString(k.label)}
          </Chip>
        ))}
        {departments.length > 1 ? <span aria-hidden="true" className="mx-1 h-5 w-px bg-outline-soft" /> : null}
        {departments.length > 1
          ? departments.map((d) => (
              <Chip key={d} active={d === department} aria-pressed={d === department} onClick={() => setPicked(d)}>
                {departmentLabel(d)}
              </Chip>
            ))
          : null}
      </div>
      <ol className="flex flex-col">
        {years.map((group, index) => (
          <li key={group.year ?? "upcoming"} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-4">
            <span className="pt-2 text-base font-bold tabular-nums text-chrome-neutral-100">{group.year ?? getString("titles_upcoming")}</span>
            <div className={`relative border-s border-outline-soft ps-6 ${index === years.length - 1 ? "pb-0" : "pb-6"}`}>
              <span aria-hidden="true" className="absolute -start-[5px] top-3.5 h-2.5 w-2.5 rounded-full bg-primary" />
              <ShelfScroller navTopClassName="top-[111px]" className="hide-scrollbar -ms-3 -mt-2 flex snap-x scroll-px-3 gap-4 pb-1 pe-3 ps-3 pt-3">
                {group.credits.map((credit) => (
                  <div key={`${credit.title.id}:${credit.department}`} className="w-[132px] shrink-0 snap-start">
                    <TitlePosterCard item={credit.title} saved={saved.has(posterId(credit.title))} caption={caption(credit)} />
                  </div>
                ))}
              </ShelfScroller>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
