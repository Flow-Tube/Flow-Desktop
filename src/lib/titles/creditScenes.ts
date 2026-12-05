import { getString, type StringKey } from "../i18n/index";

/** TMDB's keywords for a scene during the credits and one after them. */
export const DURING_CREDITS_KEYWORD = 179431;
export const AFTER_CREDITS_KEYWORD = 179430;

export type CreditScenes = "during" | "after" | "both" | null;

/**
 * Whether a movie has a scene in or after its credits, from its TMDB keywords. Viewers add these,
 * so only a keyword that is there counts: none doesn't mean there is no scene.
 */
export function creditScenes(keywords: ReadonlyArray<{ id: number }>): CreditScenes {
  const during = keywords.some((k) => k.id === DURING_CREDITS_KEYWORD);
  const after = keywords.some((k) => k.id === AFTER_CREDITS_KEYWORD);
  return during && after ? "both" : during ? "during" : after ? "after" : null;
}

const FACT: Record<NonNullable<CreditScenes>, StringKey> = {
  during: "titles_credits_scene_during",
  after: "titles_credits_scene_after",
  both: "titles_credits_scene_both",
};

const STAY: Record<NonNullable<CreditScenes>, StringKey> = {
  during: "titles_player_stay_during",
  after: "titles_player_stay_after",
  both: "titles_player_stay_both",
};

/** The fact beside a movie's runtime. */
export const creditScenesFact = (scenes: CreditScenes) => (scenes ? getString(FACT[scenes]) : null);

/** What the player says when the credits start, in place of Skip credits. */
export const stayForScenes = (scenes: NonNullable<CreditScenes>) => getString(STAY[scenes]);
