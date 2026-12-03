import { createElement, useEffect } from "react";
import { ImagePlus } from "lucide-react";

import type { TitleKind } from "../api/titles";
import { getString } from "../i18n/index";
import type { MediaMenuAction } from "../../components/ui/MediaMenu";
import { posterKey, useTitlePostersStore, type PosterTarget } from "../../store/useTitlePostersStore";

/** The poster to draw for a title: the viewer's pick, else `fallback`. */
export function usePoster(kind: TitleKind, tmdb: number, fallback: string | null): string | null {
  const picked = useTitlePostersStore((s) => s.picked[posterKey(kind, tmdb)]);
  const load = useTitlePostersStore((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);
  return picked ?? fallback;
}

/** The "Change poster" menu row for a title. */
export function changePosterAction(target: PosterTarget): MediaMenuAction {
  return {
    id: "change-poster",
    label: getString("titles_change_poster"),
    icon: createElement(ImagePlus, { size: 18 }),
    group: "go",
    onSelect: () => useTitlePostersStore.getState().openPicker(target),
  };
}
