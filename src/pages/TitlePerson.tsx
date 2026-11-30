import { useMemo } from "react";
import { Navigate, useParams } from "react-router-dom";
import { ExternalLink } from "lucide-react";

import { posterId } from "../components/titles/TitlePosterCard";
import { TitleShelf } from "../components/titles/TitleShelf";
import { TitlesError, TitlesLoading, TmdbAttribution } from "../components/titles/TitleStates";
import { Filmography } from "../components/titles/person/Filmography";
import { PersonHeader } from "../components/titles/person/PersonHeader";
import { VoiceRoles } from "../components/titles/person/VoiceRoles";
import { Button } from "../components/ui/Button";
import type { AnilistStaff, PersonPage } from "../lib/api/titles";
import { joinIsolated } from "../lib/direction";
import { getString } from "../lib/i18n/index";
import { openExternalOrOfferCopy } from "../lib/openExternal";
import { departmentLabel, lifeLine } from "../lib/titles/personFacts";
import { useAnilistStaff, usePerson } from "../lib/titles/useTitles";
import { useTitlesStore } from "../store/useTitlesStore";

const today = () => new Date().toISOString().slice(0, 10);

function Links({ links }: { links: Array<{ label: string; url: string }> }) {
  if (links.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {links.map((link) => (
        <Button key={link.url} type="button" variant="tonal" size="sm" onClick={() => void openExternalOrOfferCopy(link.url)} className="focus-visible:ring-2 focus-visible:ring-primary">
          <ExternalLink size={14} />
          {link.label}
        </Button>
      ))}
    </div>
  );
}

function TmdbPerson({ person }: { person: PersonPage }) {
  const library = useTitlesStore((s) => s.library);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  const links = [
    person.imdb ? { label: getString("titles_open_imdb"), url: `https://www.imdb.com/name/${person.imdb}/` } : null,
    { label: getString("titles_open_tmdb"), url: `https://www.themoviedb.org/person/${person.id}` },
    person.instagram ? { label: getString("titles_open_instagram"), url: `https://www.instagram.com/${person.instagram}/` } : null,
  ].filter((link): link is { label: string; url: string } => link !== null);
  return (
    <>
      <PersonHeader
        name={person.name}
        photo={person.profile}
        lines={[
          joinIsolated([person.knownForDepartment ? departmentLabel(person.knownForDepartment) : null, lifeLine(person.birthday, person.deathday, today())]) || null,
          person.placeOfBirth ? getString("titles_person_from", person.placeOfBirth) : null,
        ]}
        biography={person.biography}
        links={<Links links={links} />}
      />
      <TitleShelf title={getString("titles_known_for")} items={person.knownFor} savedIds={savedIds} idOf={posterId} />
      <Filmography credits={person.credits} initial={person.knownForDepartment} />
    </>
  );
}

function AnilistPerson({ staff }: { staff: AnilistStaff }) {
  return (
    <>
      <PersonHeader
        name={staff.name}
        native={staff.native}
        photo={staff.image}
        lines={[
          joinIsolated([staff.occupations.length > 0 ? staff.occupations.join(", ") : null, staff.born ? lifeLine(staff.born.length === 10 ? staff.born : null, staff.died, today()) : null]) || null,
          staff.homeTown ? getString("titles_person_from", staff.homeTown) : null,
          staff.yearsActive[0] ? getString("titles_years_active", staff.yearsActive[0]) : null,
          staff.alsoKnownAs.length > 0 ? getString("titles_also_known_as", staff.alsoKnownAs.join(", ")) : null,
        ]}
        biography={staff.biography}
        links={<Links links={staff.url ? [{ label: getString("titles_open_anilist"), url: staff.url }] : []} />}
      />
      <VoiceRoles roles={staff.roles} />
    </>
  );
}

function numberParam(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** A person's page: TMDB people at `/titles/person/:id`, AniList voice actors under `anilist/`. */
export default function TitlePerson() {
  const params = useParams();
  const anilistId = numberParam(params.anilistId);
  const tmdbId = anilistId ? null : numberParam(params.id);
  const person = usePerson(tmdbId);
  const staff = useAnilistStaff(anilistId);
  if (!tmdbId && !anilistId) return <Navigate to="/titles" replace />;
  const query = anilistId ? staff : person;
  return (
    <div key={anilistId ? `a${anilistId}` : `t${tmdbId}`} className="flex-1 overflow-y-auto px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-10 pb-20">
        {query.error && !query.data ? (
          <TitlesError error={query.error} onRetry={query.reload} />
        ) : staff.data ? (
          <AnilistPerson staff={staff.data} />
        ) : person.data ? (
          <TmdbPerson person={person.data} />
        ) : (
          <TitlesLoading rows={2} />
        )}
        {anilistId ? <p className="text-xs text-chrome-neutral-500">{getString("titles_anilist_credit")}</p> : <TmdbAttribution />}
      </div>
    </div>
  );
}
