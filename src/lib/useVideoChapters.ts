import { useEffect, useState } from "react";

import { getVideoDetails } from "./api/youtube";
import type { VideoChapter } from "../types/video";

/** The chapters of a video no watch page has open; empty until they are read, and where there are none. */
export function useVideoChapters(videoId: string | null): VideoChapter[] {
  const [loaded, setLoaded] = useState<{ videoId: string; chapters: VideoChapter[] } | null>(null);
  useEffect(() => {
    if (!videoId) return;
    let current = true;
    void getVideoDetails(videoId).then(
      (details) => current && setLoaded({ videoId, chapters: details.chapters ?? [] }),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [videoId]);
  return loaded?.videoId === videoId ? loaded.chapters : [];
}
