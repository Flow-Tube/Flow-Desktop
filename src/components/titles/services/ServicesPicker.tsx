import { useRef, useState } from "react";
import { Check, Tv } from "lucide-react";

import type { WatchProvider } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { useMyServices, useServiceChoices } from "../../../lib/titles/myServices";
import { useImageFallback } from "../../../lib/useImageFallback";
import { useNearViewport } from "../../../lib/nearViewport";
import { ScrollContainerContext } from "../../../lib/useScrollContainer";
import { Button } from "../../ui/Button";
import { InfoDialog } from "../../ui/InfoDialog";
import { SearchInput } from "../../ui/SearchInput";

function ServiceTile({ service, on, onToggle }: { service: WatchProvider; on: boolean; onToggle: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  // A country lists hundreds of services; TMDB refuses that many logos asked for at once.
  const near = useNearViewport(ref, true);
  const { src, onError } = useImageFallback([near ? service.logo : null]);
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={`flex items-center gap-3 rounded-xl p-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        on ? "bg-primary/15 text-chrome-neutral-100" : "text-chrome-neutral-300 hover:bg-surface-container-high"
      }`}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-container-high">
        {src ? <img src={src} alt="" onError={onError} className="h-full w-full object-cover" /> : <Tv size={16} aria-hidden />}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm">{service.name}</span>
      {on && <Check size={16} className="shrink-0 text-primary" aria-hidden />}
    </button>
  );
}

/** Chooses the streaming services the viewer has, from TMDB's list for the content country (Q10). */
export function ServicesPicker({ onClose }: { onClose: () => void }) {
  const mine = useMyServices();
  const choices = useServiceChoices(true);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(mine.ids));
  const [query, setQuery] = useState("");
  const gridRef = useRef<HTMLDivElement>(null);

  const toggle = (id: number) =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const save = () => {
    mine.save(picked);
    onClose();
  };
  const needle = query.trim().toLocaleLowerCase();
  const shown = choices.status === "ready" ? choices.services.filter((s) => s.name.toLocaleLowerCase().includes(needle)) : [];

  return (
    <InfoDialog
      title={getString("titles_services_title")}
      closeLabel={getString("close")}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {getString("cancel")}
          </Button>
          <Button type="button" variant="primary" onClick={save} disabled={choices.status !== "ready"}>
            {getString("save")}
          </Button>
        </div>
      }
    >
      <p className="mb-3 text-xs text-chrome-neutral-500">{getString("titles_services_body")}</p>
      <div className="flex flex-col gap-3">
        <SearchInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder={getString("titles_services_search")} />
        <ScrollContainerContext.Provider value={gridRef}>
        <div ref={gridRef} className="grid max-h-[50vh] grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-1 overflow-y-auto">
          {choices.status === "loading" && <p className="col-span-full py-6 text-center text-sm text-chrome-neutral-400">{getString("loading")}</p>}
          {choices.status === "error" && <p className="col-span-full py-6 text-center text-sm text-chrome-neutral-400">{getString("titles_services_failed")}</p>}
          {choices.status === "ready" && shown.length === 0 && (
            <p className="col-span-full py-6 text-center text-sm text-chrome-neutral-400">{getString("titles_services_none")}</p>
          )}
          {shown.map((service) => (
            <ServiceTile key={service.id} service={service} on={picked.has(service.id)} onToggle={() => toggle(service.id)} />
          ))}
        </div>
        </ScrollContainerContext.Provider>
      </div>
    </InfoDialog>
  );
}
