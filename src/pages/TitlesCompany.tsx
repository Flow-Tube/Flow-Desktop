import { Link, Navigate, useParams } from "react-router-dom";

import { BrowseView } from "../components/titles/browse/BrowseView";
import { ExternalLinkButtons, type ExternalLinkItem } from "../components/titles/ExternalLinkButtons";
import { PersonHeader } from "../components/titles/person/PersonHeader";
import { TitlesError, TitlesLoading } from "../components/titles/TitleStates";
import type { CompanyKind, CompanyPage } from "../lib/api/titles";
import { joinIsolated } from "../lib/direction";
import { APP_LOCALE, getPlural, getString } from "../lib/i18n/index";
import { useCompany } from "../lib/titles/useTitles";
import { useCompanyProgress } from "../lib/titles/useWatchedProgress";

function countryName(code: string | null): string | null {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([APP_LOCALE], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function CompanyHeader({ company }: { company: CompanyPage }) {
  const progress = useCompanyProgress(company.kind, company.id);
  const links: ExternalLinkItem[] = [
    company.homepage ? { label: getString("titles_open_website"), url: company.homepage } : null,
    { label: getString("titles_open_tmdb"), url: `https://www.themoviedb.org/${company.kind}/${company.id}` },
  ].filter((link): link is ExternalLinkItem => link !== null);
  return (
    <PersonHeader
      logo
      name={company.name}
      photo={company.logo}
      lines={[
        joinIsolated([getString(company.kind === "network" ? "titles_company_network" : "titles_company_studio"), company.headquarters ?? countryName(company.country)]) || null,
        progress
          ? getPlural(company.kind === "network" ? "titles_shows_watched" : "titles_films_watched", progress.total, progress.watched, company.name)
          : null,
      ]}
      biography={company.description ?? ""}
      links={
        <div className="flex flex-col gap-3">
          {company.parent ? (
            <p className="text-sm text-chrome-neutral-300">
              {getString("titles_company_part_of")}{" "}
              <Link
                to={`/titles/company/${company.parent.id}`}
                dir="auto"
                className="rounded font-semibold text-chrome-neutral-100 transition-colors duration-200 ease-out hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {company.parent.name}
              </Link>
            </p>
          ) : null}
          <ExternalLinkButtons links={links} />
        </div>
      }
    />
  );
}

/** A studio's movies and shows, or a network's shows, under its logo and description (4.2). */
export default function TitlesCompany({ kind }: { kind: CompanyKind }) {
  const id = Number(useParams().id);
  const valid = Number.isSafeInteger(id) && id > 0;
  const company = useCompany(kind, valid ? id : null);
  if (!valid) return <Navigate to="/titles" replace />;
  return (
    <div key={`${kind}:${id}`} className="flex flex-1 flex-col">
      <div className="mx-auto w-full max-w-[1600px] px-4 pt-8 sm:px-6 lg:px-8">
        {company.error && !company.data ? (
          <TitlesError error={company.error} onRetry={company.reload} />
        ) : company.data ? (
          <CompanyHeader company={company.data} />
        ) : (
          <TitlesLoading rows={1} />
        )}
      </div>
      <BrowseView browseKey={`${kind}:${id}`} header={() => null} />
    </div>
  );
}
