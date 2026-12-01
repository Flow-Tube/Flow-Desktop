import { useEffect, useState } from "react";

import { getSkipMarks, type SkipMark } from "../api/titles";

/** The mark the playhead is in, if any; credits end at the stream's end when open. */
export function activeMark(marks: SkipMark[], atMs: number, durationMs: number): SkipMark | null {
  return marks.find((mark) => atMs >= mark.startMs && atMs < (mark.endMs ?? durationMs) - 500) ?? null;
}

const NO_MARKS: SkipMark[] = [];

/**
 * Skip marks for what is playing, asked once its length is known; none while off. `saved` are the
 * marks kept with a download, used when the services don't answer or know none.
 */
export function useSkipMarks(mediaId: string, durationSec: number, enabled: boolean, saved: SkipMark[] = NO_MARKS): SkipMark[] {
  const [marks, setMarks] = useState<{ id: string; list: SkipMark[] }>({ id: "", list: [] });
  const known = Number.isFinite(durationSec) && durationSec > 0;
  useEffect(() => {
    if (!enabled || !known) return;
    let current = true;
    getSkipMarks(mediaId, Math.round(durationSec * 1000)).then(
      (list) => current && setMarks({ id: mediaId, list: list.length > 0 ? list : saved }),
      () => current && setMarks({ id: mediaId, list: saved }),
    );
    return () => {
      current = false;
    };
    // The length only matters once; later changes are the same stream reporting again.
  }, [mediaId, enabled, known]);
  return enabled && marks.id === mediaId ? marks.list : [];
}
