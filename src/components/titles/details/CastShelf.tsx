import { useState } from "react";

import type { CastCredit, CrewCredit } from "../../../lib/api/titles";
import { getPlural, getString } from "../../../lib/i18n/index";
import { personPath } from "../../../lib/titles/paths";
import { InfoDialog } from "../../ui/InfoDialog";
import { ShelfActionButton } from "../../ui/ShelfActionButton";
import { ShelfScroller } from "../../ui/ShelfScroller";
import { PersonCard } from "./PersonCard";

const SHOWN = 20;

function castRole(person: CastCredit): string | null {
  const episodes = person.episodes ? getPlural("titles_episodes_count", person.episodes) : null;
  return [person.character || null, episodes].filter(Boolean).join(" · ") || null;
}

function CreditsDialog({ cast, crew, onClose }: { cast: CastCredit[]; crew: CrewCredit[]; onClose: () => void }) {
  const departments = new Map<string, CrewCredit[]>();
  for (const person of crew) departments.set(person.department, [...(departments.get(person.department) ?? []), person]);
  const group = (title: string, people: Array<{ key: string; name: string; role: string | null; image: string | null; id: number }>) => (
    <section key={title} className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-primary">{title}</h3>
      <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-5">
        {people.map((p) => (
          <PersonCard key={p.key} name={p.name} role={p.role} image={p.image} to={personPath(p.id)} />
        ))}
      </div>
    </section>
  );
  return (
    <InfoDialog title={getString("titles_all_cast_crew")} closeLabel={getString("close")} onClose={onClose} wide>
      <div className="flex max-h-[70vh] flex-col gap-8 overflow-y-auto pe-1">
        {cast.length > 0
          ? group(getString("titles_section_cast"), cast.map((p) => ({ key: `c${p.id}`, id: p.id, name: p.name, role: castRole(p), image: p.profile })))
          : null}
        {[...departments.entries()].map(([department, people]) =>
          group(department || getString("titles_crew"), people.map((p) => ({ key: `${p.id}:${p.job}`, id: p.id, name: p.name, role: p.job, image: p.profile }))),
        )}
      </div>
    </InfoDialog>
  );
}

/** The cast by billing; the full cast and crew open in a dialog. */
export function CastShelf({ id, cast, crew }: { id?: string; cast: CastCredit[]; crew: CrewCredit[] }) {
  const [open, setOpen] = useState(false);
  if (cast.length === 0 && crew.length === 0) return null;
  return (
    <section id={id} className="flex scroll-mt-28 flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_section_cast")}</h2>
        <ShelfActionButton label={getString("titles_all_cast_crew")} onClick={() => setOpen(true)} />
      </div>
      {cast.length > 0 ? (
        <ShelfScroller className="hide-scrollbar -mx-3 flex snap-x scroll-px-3 gap-4 px-3 pb-2">
          {cast.slice(0, SHOWN).map((person) => (
            <PersonCard key={person.id} name={person.name} role={castRole(person)} image={person.profile} to={personPath(person.id)} />
          ))}
        </ShelfScroller>
      ) : null}
      {open ? <CreditsDialog cast={cast} crew={crew} onClose={() => setOpen(false)} /> : null}
    </section>
  );
}
