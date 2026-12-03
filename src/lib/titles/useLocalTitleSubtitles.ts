import { useEffect, useRef, useState } from "react";

import { openLocalSubtitle } from "../api/mediaExt";
import { useLocalSubtitleStore, videoSubtitleState, type LocalSubtitleFile } from "../../store/useLocalSubtitleStore";

export interface OpenedLocalSubtitle {
  path: string;
  name: string;
  url: string;
}

/**
 * Subtitle files the viewer added for this movie or episode, kept with the YouTube player's under
 * the title's id. Each is opened once, in the order it arrived, so a new file adds a track at the
 * end instead of moving the others. `onOpened` hears each one, `fresh` when added while playing.
 */
export function useLocalTitleSubtitles(mediaId: string, onOpened: (url: string, fresh: boolean) => void) {
  const files = useLocalSubtitleStore((s) => videoSubtitleState(s.videos, mediaId).files);
  const [opened, setOpened] = useState<OpenedLocalSubtitle[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const asked = useRef(new Set<string>());
  // Files already there when the title started are restored, not freshly added.
  const restored = useRef<{ id: string; paths: Set<string> } | null>(null);
  if (restored.current?.id !== mediaId) restored.current = { id: mediaId, paths: new Set(files.map((file) => file.path)) };
  const heard = useRef(onOpened);
  heard.current = onOpened;

  useEffect(() => {
    asked.current = new Set();
    setOpened([]);
    setMissing([]);
  }, [mediaId]);

  useEffect(() => {
    let current = true;
    // Oldest first, as the store keeps the newest at the front.
    for (const file of [...files].reverse()) {
      if (asked.current.has(file.path)) continue;
      asked.current.add(file.path);
      const fresh = !restored.current?.paths.has(file.path);
      openLocalSubtitle(file.path).then(
        (subtitle) => {
          if (!current) return;
          setOpened((list) => [...list, { path: file.path, name: file.name, url: subtitle.url }]);
          heard.current(subtitle.url, fresh);
        },
        () => current && setMissing((list) => [...list, file.path]),
      );
    }
    return () => {
      current = false;
    };
  }, [files]);

  const live = new Set(files.map((file) => file.path));
  return {
    opened: opened.filter((file) => live.has(file.path)),
    missing: files.filter((file: LocalSubtitleFile) => missing.includes(file.path)),
  };
}
