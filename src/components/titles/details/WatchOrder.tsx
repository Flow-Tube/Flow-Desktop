import { Link } from "react-router-dom";
import { Clapperboard } from "lucide-react";

import type { OrderEntry } from "../../../lib/api/titles";
import { joinIsolated } from "../../../lib/direction";
import { getString } from "../../../lib/i18n/index";
import { useHideFiller } from "../../../lib/titles/filler";
import { useAnimeWatchOrder } from "../../../lib/titles/useTitles";
import { formatLabel, storyNumbers } from "../../../lib/titles/watchOrder";
import { useImageFallback } from "../../../lib/useImageFallback";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { statusLabel } from "../tracker/trackStatus";

function Row({ entry, number, pageId }: { entry: OrderEntry; number: number | null; pageId: string }) {
  // The status of another title; cours of this page's own show would all repeat its status.
  const otherId = entry.title && entry.title.id !== pageId ? entry.title.id : null;
  const entryStatus = useTitlesStore((s) => (otherId ? s.library.find((item) => item.id === otherId)?.status : undefined));
  const { src, onError } = useImageFallback([entry.title?.poster ?? null]);
  const note = entry.current
    ? getString("titles_watch_order_here")
    : entry.optional
      ? getString("titles_watch_order_side")
      : null;
  const body = (
    <>
      <span className="w-6 shrink-0 text-center text-sm font-semibold tabular-nums text-chrome-neutral-400">{number ?? "·"}</span>
      <span className="grid h-16 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-container-high text-chrome-neutral-500">
        {src ? <img src={src} alt="" loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" /> : <Clapperboard size={16} />}
      </span>
      <span className="min-w-0 flex-1">
        <span dir="auto" className={`block truncate text-sm font-medium ${entry.current ? "text-primary" : "text-chrome-neutral-100"}`}>
          {entry.name}
        </span>
        <span className="block truncate text-xs tabular-nums text-chrome-neutral-400">
          {joinIsolated([formatLabel(entry.format), entry.year ? String(entry.year) : null, note, entryStatus ? statusLabel(entryStatus) : null])}
        </span>
      </span>
    </>
  );
  // Several cours of one show are one TMDB title, which may be this very page.
  const to = otherId && entry.title ? `/titles/${entry.title.kind}/${entry.title.tmdb}` : null;
  return (
    <li aria-current={entry.current ? "true" : undefined}>
      {to ? (
        <Link
          to={to}
          className="flex items-center gap-3 rounded-xl p-2 transition-colors duration-200 ease-out hover:bg-surface-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {body}
        </Link>
      ) : (
        <div className={`flex items-center gap-3 rounded-xl p-2 ${entry.current ? "bg-surface-container-high" : ""}`}>{body}</div>
      )}
    </li>
  );
}

/** An anime's prequels, sequels and side stories in order; hidden when it stands alone or can't load. */
export function WatchOrder({ id, anilist, pageId }: { id?: string; anilist: number; pageId: string }) {
  const order = useAnimeWatchOrder(anilist);
  const [hideFiller] = useHideFiller();
  const all = order.data ?? [];
  // Hide filler leaves side stories out too, but never the page's own entry.
  const entries = hideFiller ? all.filter((entry) => !entry.optional || entry.current) : all;
  if (entries.length < 2) return null;
  const numbers = storyNumbers(entries);
  return (
    <section id={id} className="flex scroll-mt-28 flex-col gap-3">
      <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_watch_order")}</h2>
      <ol className="surface-panel grid gap-1 rounded-2xl p-2 md:grid-cols-2">
        {entries.map((entry, i) => (
          <Row key={entry.anilist} entry={entry} number={numbers[i] ?? null} pageId={pageId} />
        ))}
      </ol>
      <p className="text-xs text-chrome-neutral-500">{getString("titles_watch_order_credit")}</p>
    </section>
  );
}
