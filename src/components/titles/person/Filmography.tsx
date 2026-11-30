import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import type { PersonCredit } from "../../../lib/api/titles";
import { joinIsolated } from "../../../lib/direction";
import { getPlural, getString } from "../../../lib/i18n/index";
import { titlePath } from "../../../lib/titles/paths";
import { departmentLabel } from "../../../lib/titles/personFacts";
import { Chip } from "../../ui/Chip";

/** Everything they worked on, newest first, one department at a time. */
export function Filmography({ credits, initial }: { credits: PersonCredit[]; initial: string }) {
  const departments = useMemo(() => {
    const counts = new Map<string, number>();
    for (const credit of credits) counts.set(credit.department, (counts.get(credit.department) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([department]) => department);
  }, [credits]);
  const [picked, setPicked] = useState<string | null>(null);
  const department = picked ?? (departments.includes(initial) ? initial : departments[0]);
  const shown = credits.filter((credit) => credit.department === department);
  if (credits.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_filmography")}</h2>
      {departments.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {departments.map((d) => (
            <Chip key={d} active={d === department} aria-pressed={d === department} onClick={() => setPicked(d)}>
              {departmentLabel(d)}
            </Chip>
          ))}
        </div>
      ) : null}
      <ol className="divide-y divide-outline-soft">
        {shown.map((credit) => (
          <li key={`${credit.title.id}:${credit.department}`}>
            <Link
              to={titlePath(credit.title.kind, credit.title.tmdb)}
              className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-baseline gap-4 rounded-lg px-2 py-3 transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="text-sm tabular-nums text-chrome-neutral-400">{credit.date?.slice(0, 4) ?? "—"}</span>
              <span className="min-w-0">
                <span dir="auto" className="block truncate text-sm font-medium text-chrome-neutral-100">{credit.title.title}</span>
                <span className="block truncate text-xs text-chrome-neutral-400">
                  {joinIsolated([
                    getString(credit.title.kind === "movie" ? "titles_kind_movie" : "titles_kind_tv"),
                    credit.role || null,
                    credit.episodes ? getPlural("titles_episodes_count", credit.episodes) : null,
                  ])}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
