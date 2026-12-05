import { useEffect, useState } from "react";

import { getExternalPlayers, type ExternalPlayer } from "../api/mediaExt";

/** Installed players don't change while the app runs, so they are looked up once. */
let found: Promise<ExternalPlayer[]> | null = null;

/** The video players installed here; empty until known, and when none are or the lookup fails. */
export function useExternalPlayers(): ExternalPlayer[] {
  const [players, setPlayers] = useState<ExternalPlayer[]>([]);
  useEffect(() => {
    let live = true;
    found ??= getExternalPlayers().catch(() => []);
    void found.then((list) => live && setPlayers(list));
    return () => {
      live = false;
    };
  }, []);
  return players;
}
