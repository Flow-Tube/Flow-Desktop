import { createContext } from "react";

/**
 * Where the Watch page's player draws a glow that spreads onto the page: a layer under the text
 * columns, while the picture itself sits above them. Null everywhere else, where the glow stays
 * inside the player.
 */
export const AmbientGlowHostContext = createContext<HTMLElement | null>(null);
