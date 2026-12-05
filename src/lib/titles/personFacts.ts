import { getString, type StringKey } from "../i18n/index";
import { formatAirDate } from "./format";

const DEPARTMENTS: Record<string, StringKey> = {
  Acting: "titles_department_acting",
  Directing: "titles_department_directing",
  Writing: "titles_department_writing",
  Production: "titles_department_production",
  Sound: "titles_department_sound",
  Camera: "titles_department_camera",
  Editing: "titles_department_editing",
  Creator: "titles_department_creator",
};

/** A TMDB department in the interface language, or as TMDB names it. */
export function departmentLabel(department: string): string {
  return DEPARTMENTS[department] ? getString(DEPARTMENTS[department]) : department;
}

/** Whole years between two `YYYY-MM-DD` dates; `null` when either can't be read. */
export function yearsBetween(from: string | null, to: string): number | null {
  const parse = (date: string | null) => {
    const match = date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
    return match ? { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) } : null;
  };
  const a = parse(from);
  const b = parse(to);
  if (!a || !b) return null;
  return b.y - a.y - (b.m < a.m || (b.m === a.m && b.d < a.d) ? 1 : 0);
}

/** "Born 3 Oct 1967 (age 59)", or "Died … (aged …)" for someone who died. */
export function lifeLine(birthday: string | null, deathday: string | null, today: string): string | null {
  const born = formatAirDate(birthday);
  if (deathday) {
    const died = formatAirDate(deathday);
    const aged = yearsBetween(birthday, deathday);
    return died && aged !== null ? getString("titles_person_died", died, aged) : null;
  }
  if (!born) return null;
  const age = yearsBetween(birthday, today);
  return age !== null ? getString("titles_person_born_age", born, age) : getString("titles_person_born", born);
}
