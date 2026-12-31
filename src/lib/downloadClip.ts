/** Helpers for parsing, formatting, validating, and sizing partial / clip downloads. */

export type ClipValidationErrorKey =
  | "download_clip_invalid_format"
  | "download_clip_end_after_start"
  | "download_clip_exceeds_duration";

export type ClipValidationResult =
  | { ok: true; startSeconds: number; endSeconds: number }
  | { ok: false; errorKey: ClipValidationErrorKey };

/**
 * Parses `SS`, `MM:SS`, or `HH:MM:SS` (with optional fractional seconds) into seconds.
 * Returns `null` when the string is empty or malformed.
 */
export function parseClipTimestamp(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(":");
  if (parts.length > 3) return null;
  if (parts.some((part) => !/^\d+(?:\.\d+)?$/.test(part))) return null;

  const numbers = parts.map(Number);
  if (numbers.some((value) => !Number.isFinite(value) || value < 0)) return null;

  const [a, b, c] = numbers;
  if (numbers.length === 1 && a !== undefined) {
    return a;
  }
  if (numbers.length === 2 && a !== undefined && b !== undefined) {
    if (!Number.isInteger(a) || b >= 60) return null;
    return a * 60 + b;
  }
  if (a === undefined || b === undefined || c === undefined) return null;
  if (!Number.isInteger(a) || !Number.isInteger(b) || b >= 60 || c >= 60) {
    return null;
  }
  return a * 3600 + b * 60 + c;
}

/** Formats seconds as `M:SS` or `H:MM:SS` for clip time inputs. */
export function formatClipClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}

export function validateClipRange(
  startText: string,
  endText: string,
  durationSeconds: number,
): ClipValidationResult {
  const startSeconds = parseClipTimestamp(startText);
  const endSeconds = parseClipTimestamp(endText);
  if (startSeconds === null || endSeconds === null) {
    return { ok: false, errorKey: "download_clip_invalid_format" };
  }
  if (endSeconds <= startSeconds) {
    return { ok: false, errorKey: "download_clip_end_after_start" };
  }
  if (durationSeconds > 0) {
    if (startSeconds >= durationSeconds || endSeconds > durationSeconds + 0.5) {
      return { ok: false, errorKey: "download_clip_exceeds_duration" };
    }
    const clampedEnd = Math.min(endSeconds, durationSeconds);
    if (clampedEnd <= startSeconds) {
      return { ok: false, errorKey: "download_clip_exceeds_duration" };
    }
    return { ok: true, startSeconds, endSeconds: clampedEnd };
  }
  return { ok: true, startSeconds, endSeconds };
}

export function estimateClipBytes(
  fullSizeBytes: number | null,
  clipDurationSeconds: number,
  totalDurationSeconds: number,
): number | null {
  if (!fullSizeBytes || fullSizeBytes <= 0 || totalDurationSeconds <= 0 || clipDurationSeconds <= 0) {
    return null;
  }
  const ratio = Math.min(1, clipDurationSeconds / totalDurationSeconds);
  return Math.max(1, Math.round(fullSizeBytes * ratio));
}
