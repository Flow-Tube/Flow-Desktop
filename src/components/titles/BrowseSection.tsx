import { useRef } from "react";
import { useNavigate } from "react-router-dom";

import type { BrowseGroup, TitleRow } from "../../lib/api/titles";
import { getString } from "../../lib/i18n/index";
import { useNearViewport } from "../../lib/nearViewport";
import { useBrowseRows } from "../../lib/titles/useTitles";
import { ShelfActionButton } from "../ui/ShelfActionButton";
import { TitleSectionHeading } from "./TitleSectionHeading";
import { TitleShelf } from "./TitleShelf";
import type { PosterItem } from "./TitlePosterCard";
import { TitlesError, TitlesLoading } from "./TitleStates";
import { titleOfRow } from "./rowTitles";

export const browsePath = (key: string) => `/titles/browse/${encodeURIComponent(key)}`;

interface ShelvesProps {
  rows: TitleRow[];
  savedIds: ReadonlySet<string>;
  idOf: (item: PosterItem) => string;
  lazy: boolean;
}

function Shelves({ rows, savedIds, idOf, lazy }: ShelvesProps) {
  const navigate = useNavigate();
  return (
    <>
      {rows.map((row) => {
        const title = titleOfRow(row);
        if (!title) return null;
        return (
          <TitleShelf
            key={`${row.key}:${row.label ?? ""}`}
            title={title}
            items={row.items}
            savedIds={savedIds}
            idOf={idOf}
            lazy={lazy}
            browsing
            action={row.more ? <ShelfActionButton label={getString("titles_see_all")} onClick={() => navigate(browsePath(row.more!))} /> : null}
          />
        );
      })}
    </>
  );
}

interface BrowseSectionProps {
  id: string;
  group: BrowseGroup;
  title: string;
  credit?: string;
  /** Load straight away rather than when it scrolls near. */
  eager?: boolean;
  savedIds: ReadonlySet<string>;
  idOf: (item: PosterItem) => string;
}

/** A section of TMDB rows; one further down the page asks TMDB only once it scrolls near. */
export function BrowseSection({ id, group, title, credit, eager = false, savedIds, idOf }: BrowseSectionProps) {
  const ref = useRef<HTMLElement>(null);
  const near = useNearViewport(ref, !eager);
  const rows = useBrowseRows(group, eager || near);
  if (rows.data?.length === 0) return null;
  return (
    <section ref={ref} id={id} className="flex scroll-mt-20 flex-col gap-8">
      <TitleSectionHeading title={title} credit={credit} />
      {rows.error && !rows.data ? (
        <TitlesError error={rows.error} onRetry={rows.reload} />
      ) : rows.data ? (
        <Shelves rows={rows.data} savedIds={savedIds} idOf={idOf} lazy={!eager} />
      ) : (
        <TitlesLoading rows={2} />
      )}
    </section>
  );
}

/** Continue watching and the rows like what was watched or saved lately. */
export function ForYouSection({ id, rows, savedIds, idOf }: Pick<BrowseSectionProps, "id" | "savedIds" | "idOf"> & { rows: TitleRow[] }) {
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-8">
      <TitleSectionHeading title={getString("titles_section_for_you")} />
      <Shelves rows={rows} savedIds={savedIds} idOf={idOf} lazy={false} />
    </section>
  );
}
