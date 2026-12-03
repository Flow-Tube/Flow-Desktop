import { useEffect, useState } from "react";

import { getSkipMarks, type SkipMark } from "../api/titles";
import type { SponsorBlockCategory } from "../../store/useSettingsStore";

/** The SponsorBlock category whose colour each mark takes on the seek bar. */
export const MARK_COLOR_CATEGORY: Record<SkipMark["kind"], SponsorBlockCategory> = { intro: "intro", recap: "preview", credits: "outro" };

export interface MarkSpan {
  mark: SkipMark;
  /** Percent of the bar. */
  left: number;
  width: number;
}

/** Where each mark sits on a bar of this length; credits without an end run to the end. */
export function markSpans(marks: SkipMark[], durationMs: number): MarkSpan[] {
  if (!(durationMs > 0)) return [];
  const clamp = (ms: number) => Math.min(durationMs, Math.max(0, ms));
  return marks.flatMap((mark) => {
    const start = clamp(mark.startMs);
    const end = clamp(mark.endMs ?? durationMs);
    return end > start ? [{ mark, left: (start / durationMs) * 100, width: ((end - start) / durationMs) * 100 }] : [];
  });
}

/** The mark a point on the bar falls in, for the hover label. */
export function markAt(marks: SkipMark[], atMs: number, durationMs: number): SkipMark | null {
  return marks.find((mark) => atMs >= mark.startMs && atMs < (mark.endMs ?? durationMs)) ?? null;
}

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
