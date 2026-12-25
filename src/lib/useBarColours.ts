import { useEffect } from "react";

import { SETTINGS } from "./settings/schema";
import { useArtworkSwatches } from "./useArtworkSwatches";
import { useCoverColorSample } from "./useCoverColorSample";
import type { Rgb } from "./useDominantColor";
import { usePreference } from "./usePreference";
import { useMusicPlayerStore } from "../store/useMusicPlayerStore";

/** The native bars' accent while it isn't the theme's; nativeGlass.ts reads it. */
export const BAR_ACCENT_VAR = "--ios-bar-accent";

const hex = ({ r, g, b }: Rgb) => `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;

/** Gives the bars at the top and bottom the colour of the song's cover while a song is open. Mounted once. */
export function useBarColours(): void {
  const [choice] = usePreference(SETTINGS.BAR_COLOURS);
  const cover = useMusicPlayerStore((state) => (choice === "music" ? state.currentTrack?.thumbnail ?? null : null));
  const swatches = useArtworkSwatches(useCoverColorSample(cover));
  const colour = cover ? swatches?.accent ?? swatches?.base ?? null : null;
  const accent = colour ? hex(colour) : null;
  useEffect(() => {
    const { style } = document.documentElement;
    if (accent) style.setProperty(BAR_ACCENT_VAR, accent);
    else style.removeProperty(BAR_ACCENT_VAR);
  }, [accent]);
}
