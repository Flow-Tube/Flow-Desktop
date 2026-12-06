import { invokeBackend } from "./errors";

/** What Pick for me and dynamic lists filter saved titles on. Runtime is a usual episode for a show. */
export interface TitleFacts {
  runtime: number | null;
  genres: number[];
  companies: number[];
  language: string;
  year: number | null;
  score: number | null;
  /** Services streaming it in the content country (subscription, free or with ads). */
  providers: number[];
}

/** Facts of saved movies and shows by title id; titles TMDB couldn't answer for are missing. */
export function getTitleFacts(ids: string[]): Promise<Record<string, TitleFacts>> {
  return invokeBackend<Record<string, TitleFacts>>("titles_facts", { ids });
}
