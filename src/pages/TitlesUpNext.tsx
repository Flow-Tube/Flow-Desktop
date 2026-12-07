import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ListVideo } from "lucide-react";

import { ContinueCard } from "../components/titles/ContinueWatchingShelf";
import { TitlesLoading } from "../components/titles/TitleStates";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { ShelfActionButton } from "../components/ui/ShelfActionButton";
import { getString } from "../lib/i18n/index";
import { useUpNext } from "../lib/titles/useUpNext";
import { useTitleWatchStore } from "../store/useTitleWatchStore";

/** The next episode of every show being watched, behind the continue watching shelf's View all. */
export default function TitlesUpNext() {
  const navigate = useNavigate();
  const { items, failed, reload } = useUpNext();
  // Closing the player changes where things stand.
  const playing = useTitleWatchStore((s) => s.request !== null);
  const wasPlaying = useRef(playing);
  useEffect(() => {
    if (wasPlaying.current && !playing) reload();
    wasPlaying.current = playing;
  }, [playing, reload]);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 pb-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">{getString("titles_up_next")}</h1>
          <ShelfActionButton label={getString("titles_calendar")} onClick={() => navigate("/titles/calendar")} />
        </div>
        {failed && !items ? (
          <EmptyState icon={ListVideo} title={getString("titles_up_next_failed")}>
            <Button variant="tonal" onClick={reload}>
              {getString("retry")}
            </Button>
          </EmptyState>
        ) : !items ? (
          <TitlesLoading rows={2} />
        ) : items.length === 0 ? (
          <EmptyState icon={ListVideo} title={getString("titles_up_next_empty_title")} body={getString("titles_up_next_empty_body")} />
        ) : (
          <div className="grid grid-cols-1 gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {items.map((item) => (
              <ContinueCard key={item.title.id} item={item} onChanged={reload} className="min-w-0" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
