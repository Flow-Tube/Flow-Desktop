import { useEffect, useMemo } from "react";

import type { LocalMediaFile } from "../api/localMedia";
import type { LocalMatch } from "../api/titleLocalMatches";
import { useLocalMatchesStore } from "../../store/useLocalMatchesStore";
import { useLocalMediaStore } from "../../store/useLocalMediaStore";

/** A matched file, or one whose drive isn't connected: the library hides those, so only its name is known. */
export type MatchedFile = { file: LocalMediaFile; fileName: string } | { file: null; fileName: string };

/** Each movie's or episode's file from the matches, by title id. */
export function matchedFiles(matches: readonly LocalMatch[], files: readonly LocalMediaFile[]): Map<string, MatchedFile> {
  const byId = new Map(files.map((file) => [file.id, file]));
  const found = new Map<string, MatchedFile>();
  for (const match of matches) {
    const id = match.mediaId;
    if (id === null || !(match.confirmed || match.confidence === "sure")) continue;
    // A reachable copy wins over one on a missing drive, whichever was matched first.
    if (found.get(id)?.file) continue;
    const file = byId.get(match.fileId);
    if (file) found.set(id, { file, fileName: file.fileName });
    else if (match.driveMissing && !found.has(id)) found.set(id, { file: null, fileName: match.fileName });
  }
  return found;
}

/**
 * The library video matched to each movie or episode, by title id: confirmed matches and sure
 * ones, for files still in the library or on a drive that isn't connected. Reads the library and
 * the matches once.
 */
export function useMatchedFiles(): ReadonlyMap<string, MatchedFile> {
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

  return useMemo(() => matchedFiles(matches, files), [matches, files]);
}
