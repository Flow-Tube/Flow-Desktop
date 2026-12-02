import { useEffect, useMemo } from "react";

import type { LocalMediaFile } from "../api/localMedia";
import { useLocalMatchesStore } from "../../store/useLocalMatchesStore";
import { useLocalMediaStore } from "../../store/useLocalMediaStore";

/**
 * The library video matched to each movie or episode, by title id: confirmed matches and sure
 * ones, for files still in the library. Reads the library and the matches once.
 */
export function useMatchedFiles(): ReadonlyMap<string, LocalMediaFile> {
  const matches = useLocalMatchesStore((s) => s.matches);
  const matchesLoaded = useLocalMatchesStore((s) => s.loaded);
  const loadMatches = useLocalMatchesStore((s) => s.load);
  const files = useLocalMediaStore((s) => s.files);
  const filesLoaded = useLocalMediaStore((s) => s.loaded);
  const loadFiles = useLocalMediaStore((s) => s.load);

  useEffect(() => {
    if (!matchesLoaded) void loadMatches();
  }, [matchesLoaded, loadMatches]);
  useEffect(() => {
    if (!filesLoaded) void loadFiles();
  }, [filesLoaded, loadFiles]);

  return useMemo(() => {
    const byId = new Map(files.map((file) => [file.id, file]));
    const found = new Map<string, LocalMediaFile>();
    for (const match of matches) {
      const counts = match.mediaId !== null && (match.confirmed || match.confidence === "sure");
      const file = byId.get(match.fileId);
      if (counts && file && !found.has(match.mediaId!)) found.set(match.mediaId!, file);
    }
    return found;
  }, [matches, files]);
}
