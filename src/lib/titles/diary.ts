import type { DiaryEntry } from "../api/titleTracker";

export interface DiaryMonth {
  /** `YYYY-MM`, or "before" for watches whose date isn't known. */
  key: string;
  /** The month's first day, local time; null for "before". */
  start: Date | null;
  entries: DiaryEntry[];
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The diary in its order (newest first, undated last), split into calendar months. */
export function diaryMonths(entries: DiaryEntry[]): DiaryMonth[] {
  const months: DiaryMonth[] = [];
  for (const entry of entries) {
    const date = entry.watchedAt === null ? null : new Date(entry.watchedAt);
    const key = date ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}` : "before";
    const last = months[months.length - 1];
    if (last?.key === key) last.entries.push(entry);
    else months.push({ key, start: date ? new Date(date.getFullYear(), date.getMonth(), 1) : null, entries: [entry] });
  }
  return months;
}

/** A time as a date field's `YYYY-MM-DD`, local time. */
export function toDateInput(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A date field's `YYYY-MM-DD` as local noon, so the day holds in every time zone; null when invalid. */
export function fromDateInput(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return Number.isNaN(date.getTime()) || date.getDate() !== Number(match[3]) ? null : date.getTime();
}

/** Ratings are halves of five stars: 7 reads as 3.5. */
export function starsOf(rating: number): string {
  return (rating / 2).toLocaleString(undefined, { maximumFractionDigits: 1 });
}

/** The movie or show a movie, show or episode id belongs to: an episode's show. */
export function ownerIdOf(mediaId: string): string {
  const episode = /^title:e(\d+):\d+:\d+$/.exec(mediaId);
  return episode ? `title:t${episode[1]}` : mediaId;
}
