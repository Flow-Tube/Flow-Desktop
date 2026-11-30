import { useCallback, useEffect, useState } from "react";

import { normalizeBackendError, type BackendApiError } from "../api/errors";
import {
  addStremioAddon,
  getStremioAddons,
  removeStremioAddon,
  setStremioAddonEnabled,
  type AddedStremioAddon,
} from "../api/mediaExt";

export interface StremioAddons {
  addons: AddedStremioAddon[] | null;
  error: BackendApiError | null;
  reload: () => void;
  add: (url: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Switches at once and switches back if saving fails. */
  setEnabled: (id: string, enabled: boolean) => Promise<void>;
}

/** The Stremio add-ons added as sources. */
export function useStremioAddons(enabled: boolean): StremioAddons {
  const [addons, setAddons] = useState<AddedStremioAddon[] | null>(null);
  const [error, setError] = useState<BackendApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setError(null);
    getStremioAddons().then(
      (list) => live && setAddons(list),
      (caught) => live && setError(normalizeBackendError(caught)),
    );
    return () => {
      live = false;
    };
  }, [enabled, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const add = useCallback(
    async (url: string) => {
      await addStremioAddon(url);
      reload();
    },
    [reload],
  );

  const remove = useCallback(
    async (id: string) => {
      await removeStremioAddon(id);
      setAddons((list) => list?.filter((addon) => addon.id !== id) ?? null);
    },
    [],
  );

  const setEnabled = useCallback(async (id: string, on: boolean) => {
    const flip = (value: boolean) => setAddons((list) => list?.map((addon) => (addon.id === id ? { ...addon, enabled: value } : addon)) ?? null);
    flip(on);
    try {
      await setStremioAddonEnabled(id, on);
    } catch (caught) {
      flip(!on);
      throw caught;
    }
  }, []);

  return { addons, error, reload, add, remove, setEnabled };
}
