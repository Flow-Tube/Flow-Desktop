import { useEffect, useMemo, useState } from "react";

import { getTitleServices, type WatchProvider } from "../api/titles";
import { SETTINGS } from "../settings/schema";
import { usePreference } from "../usePreference";

export function parseServices(raw: string): number[] {
  return raw
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((id) => Number.isInteger(id) && id > 0);
}

/** The streaming services the viewer has (Q10), as provider ids, and whether they've chosen yet. */
export function useMyServices(): { ids: ReadonlySet<number>; chosen: boolean; save: (ids: Iterable<number>) => void } {
  const [raw, setRaw] = usePreference(SETTINGS.TITLES_SERVICES, "");
  const ids = useMemo(() => new Set(parseServices(raw)), [raw]);
  return { ids, chosen: ids.size > 0, save: (next) => setRaw([...new Set(next)].join(",")) };
}

/** Each tier's providers with the viewer's own services first, otherwise in TMDB's order. */
export function mineFirst<T extends { id: number }>(providers: readonly T[], mine: ReadonlySet<number>): T[] {
  return [...providers.filter((p) => mine.has(p.id)), ...providers.filter((p) => !mine.has(p.id))];
}

export type ServicesState = { status: "loading" } | { status: "error" } | { status: "ready"; services: WatchProvider[] };

/** The services offered in the content country, read while `active`. */
export function useServiceChoices(active: boolean): ServicesState {
  const [state, setState] = useState<ServicesState>({ status: "loading" });
  useEffect(() => {
    if (!active) return;
    let live = true;
    setState({ status: "loading" });
    getTitleServices().then(
      (services) => live && setState({ status: "ready", services }),
      (error) => {
        console.error("Failed to read streaming services", error);
        if (live) setState({ status: "error" });
      },
    );
    return () => {
      live = false;
    };
  }, [active]);
  return state;
}
