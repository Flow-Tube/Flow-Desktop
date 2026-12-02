import { useEffect, useMemo } from "react";
import { Navigate, useParams } from "react-router-dom";
import { ListPlus } from "lucide-react";

import { DetailsHero } from "../components/titles/details/DetailsHero";
import { TitleGrid } from "../components/titles/TitleGrid";
import { posterId, type PosterItem } from "../components/titles/TitlePosterCard";
import { TitlesError, TitlesLoading, TmdbAttribution } from "../components/titles/TitleStates";
import { statusLabel } from "../components/titles/tracker/trackStatus";
import { Button } from "../components/ui/Button";
import { joinIsolated } from "../lib/direction";
import { getPlural, getString } from "../lib/i18n/index";
import { listItemOf } from "../lib/titles/titleLists";
import { useCollection } from "../lib/titles/useTitles";
import { useTitleListsStore } from "../store/useTitleListsStore";
import { useTitlesStore } from "../store/useTitlesStore";

/** A movie collection (franchise) in release order, with where you are in it (4.4). */
export default function TitlesCollection() {
  const id = Number(useParams().id);
  const valid = Number.isSafeInteger(id) && id > 0;
  const collection = useCollection(valid ? id : null);
  const library = useTitlesStore((s) => s.library);
  const libraryLoaded = useTitlesStore((s) => s.libraryLoaded);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const openAdd = useTitleListsStore((s) => s.openAdd);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  const statuses = useMemo(() => new Map(library.map((entry) => [entry.id, entry.status])), [library]);

  useEffect(() => {
    if (!libraryLoaded) void loadLibrary();
  }, [libraryLoaded, loadLibrary]);

  if (!valid) return <Navigate to="/titles" replace />;
  const page = collection.data;
  const parts = page?.parts ?? [];
  const years = parts.map((part) => part.year).filter((year): year is number => year !== null);
  const span = years.length > 0 ? (years[0] === years[years.length - 1] ? String(years[0]) : `${years[0]}–${years[years.length - 1]}`) : null;
  const done = parts.filter((part) => statuses.get(part.id) === "completed").length;
  const caption = (item: PosterItem) => {
    const status = statuses.get(posterId(item));
    return joinIsolated([item.year ? String(item.year) : null, status ? statusLabel(status) : null]) || null;
  };

  return (
    <div key={id} className="flex-1 overflow-y-auto">
      <div className="flex flex-col pb-20">
        {collection.error && !page ? (
          <div className="mx-auto w-full max-w-[1600px] px-4 pt-10 sm:px-6 lg:px-8">
            <TitlesError error={collection.error} onRetry={collection.reload} />
          </div>
        ) : page ? (
          <>
            <DetailsHero
              title={page.name}
              backdrop={page.backdrop}
              logo={null}
              genres={[]}
              tagline=""
              overview={page.overview}
              note={done > 0 ? getString("titles_collection_done", done, parts.length) : null}
              meta={[getString("titles_collection"), getPlural("titles_list_count", parts.length), span]}
              actions={
                parts.length > 0 ? (
                  <Button variant="tonal" onClick={() => openAdd(parts.map(listItemOf))}>
                    <ListPlus size={16} />
                    {getString("titles_add_to_custom_list")}
                  </Button>
                ) : null
              }
            />
            {/* Starts inside the hero's fade, as far up as the title page's section links. */}
            <section className="relative z-10 mx-auto -mt-[9vh] flex w-full max-w-[1600px] flex-col gap-4 px-4 sm:px-6 lg:px-8">
              <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_collection_in_order")}</h2>
              <TitleGrid items={parts} savedIds={savedIds} idOf={posterId} captionOf={caption} />
            </section>
          </>
        ) : (
          <div className="mx-auto w-full max-w-[1600px] px-4 pt-10 sm:px-6 lg:px-8">
            <TitlesLoading rows={2} />
          </div>
        )}
        <div className="mx-auto mt-10 w-full max-w-[1600px] px-4 sm:px-6 lg:px-8">
          <TmdbAttribution />
        </div>
      </div>
    </div>
  );
}
