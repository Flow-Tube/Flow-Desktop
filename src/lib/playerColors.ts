/**
 * The full player's colours, ported from Flow Android's `MusicPlayerTheme.kt`.
 * Hue and chroma come from the cover; every role sits at a fixed tone and is
 * re-clamped against the surface it is drawn on, so a pale, dark or grey cover
 * never leaves text or controls unreadable.
 */
import type { ArtworkSwatches } from "./color/artworkSwatches";
import { contrastRatio, css, ensureContrastOn, luminance, mix, parseHex, tone, withTone } from "./color/tone";
import type { ThemeColors } from "./themes";
import type { Rgb } from "./useDominantColor";

/** Android's `MusicPlayerBackgroundStyle`, under the same names. */
export type PlayerBackgroundStyle = "blur_gradient" | "blur" | "gradient" | "liquid" | "immersive" | "default";
export const PLAYER_BACKGROUND_STYLES: readonly PlayerBackgroundStyle[] = ["blur_gradient", "blur", "gradient", "liquid", "immersive", "default"];

export type LyricsColorMode = "artwork" | "controls" | "neutral";
export const LYRICS_COLOR_MODES: readonly LyricsColorMode[] = ["artwork", "controls", "neutral"];

export function isLyricsColorMode(value: string): value is LyricsColorMode {
  return (LYRICS_COLOR_MODES as readonly string[]).includes(value);
}

export function isPlayerBackgroundStyle(value: string): value is PlayerBackgroundStyle {
  return (PLAYER_BACKGROUND_STYLES as readonly string[]).includes(value);
}
export type PlainControlColors = "monochrome" | "app_theme";

const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const BLACK: Rgb = { r: 0, g: 0, b: 0 };
/** Android's `PaletteInkDark`. */
const INK_DARK: Rgb = { r: 22, g: 22, b: 22 };
const NEUTRAL_ACCENT: Rgb = { r: 255, g: 0, b: 51 };

interface Roles {
  surface: Rgb;
  ink: Rgb;
  primary: Rgb;
  onPrimary: Rgb;
  primaryContainer: Rgb;
  onPrimaryContainer: Rgb;
}

/** What the backdrop paints with: the cover's two swatches over a ground. */
export interface BackdropColors {
  ground: Rgb;
  base: Rgb;
  accent: Rgb;
}

/** The artwork styles that have a light version; Immersive keeps its dark scrim over the photo. */
export function canTurnLight(style: PlayerBackgroundStyle): boolean {
  return style === "gradient" || style === "blur" || style === "blur_gradient" || style === "liquid";
}

/** Light only when the user asked for it and the app itself is light. */
export function playerTurnsLight(style: PlayerBackgroundStyle, followLightTheme: boolean, appSurface: Rgb): boolean {
  return followLightTheme && canTurnLight(style) && luminance(appSurface) > 0.5;
}

const lightSurfaceOf = (base: Rgb) => withTone(base, 95, 12);

function darkRoles(base: Rgb, seed: Rgb): Roles {
  const surface = tone(base) > 30 ? withTone(base, 26) : base;
  return {
    surface,
    ink: WHITE,
    primary: ensureContrastOn(withTone(seed, 80), surface, 4.5),
    onPrimary: withTone(seed, 20),
    primaryContainer: withTone(seed, 30),
    onPrimaryContainer: withTone(seed, 90),
  };
}

function lightRoles(base: Rgb, seed: Rgb): Roles {
  const surface = lightSurfaceOf(base);
  return {
    surface,
    ink: INK_DARK,
    primary: ensureContrastOn(withTone(seed, 40), surface, 4.5),
    onPrimary: WHITE,
    primaryContainer: withTone(seed, 90, 30),
    onPrimaryContainer: withTone(seed, 10),
  };
}

export function backdropColors(base: Rgb, accent: Rgb, light: boolean): BackdropColors {
  return light
    ? { ground: lightSurfaceOf(base), base: withTone(base, 90, 24), accent: withTone(accent, 82, 36) }
    : { ground: BLACK, base, accent };
}

/** Control roles from the app theme, kept readable on the player's surface. */
function appThemeControls(roles: Roles, app: ThemeColors): Roles {
  const primary = ensureContrastOn(parseHex(app.primary) ?? NEUTRAL_ACCENT, roles.surface, 3);
  const onPrimary = parseHex(app.onPrimary) ?? WHITE;
  return {
    ...roles,
    primary,
    onPrimary: contrastRatio(onPrimary, primary) >= 3 ? onPrimary : luminance(primary) > 0.4 ? INK_DARK : WHITE,
    primaryContainer: mix(roles.surface, primary, 0.3),
    onPrimaryContainer: roles.ink,
  };
}

/** White controls on a dark player, black on a light one; switched-on toggles fill solid. */
function monochromeControls(roles: Roles): Roles {
  const dark = luminance(roles.surface) < 0.5;
  const ink = dark ? WHITE : BLACK;
  const paper = dark ? BLACK : WHITE;
  return { ...roles, primary: ink, onPrimary: paper, primaryContainer: ink, onPrimaryContainer: paper };
}

export interface PlayerColorInput {
  swatches: ArtworkSwatches | null;
  style: PlayerBackgroundStyle;
  /** The app theme's colours for the variant the player is shown in. */
  app: ThemeColors;
  light: boolean;
  artworkControls: boolean;
  plainControls: PlainControlColors;
}

export interface PlayerColors {
  roles: Roles;
  backdrop: BackdropColors;
}

export function playerColors({ swatches, style, app, light, artworkControls, plainControls }: PlayerColorInput): PlayerColors {
  const appSurface = parseHex(app.background) ?? BLACK;
  const appInk = parseHex(app.onSurface) ?? WHITE;
  const appPrimary = parseHex(app.primary) ?? NEUTRAL_ACCENT;
  const base = swatches?.base ?? parseHex(app.surface) ?? appSurface;
  const seed = swatches?.accent ?? appPrimary;

  // Default follows the app theme entirely, as Android's DEFAULT style does.
  const playerRoles: Roles =
    style === "default"
      ? {
          surface: appSurface,
          ink: appInk,
          primary: ensureContrastOn(appPrimary, appSurface, 3),
          onPrimary: parseHex(app.onPrimary) ?? WHITE,
          primaryContainer: mix(appSurface, appPrimary, 0.3),
          onPrimaryContainer: appInk,
        }
      : light
        ? lightRoles(base, seed)
        : darkRoles(base, seed);

  const roles = artworkControls
    ? playerRoles
    : plainControls === "app_theme"
      ? appThemeControls(playerRoles, app)
      : monochromeControls(playerRoles);

  return {
    roles,
    backdrop: style === "default" ? { ground: appSurface, base: appSurface, accent: appSurface } : backdropColors(base, seed, light),
  };
}

/**
 * CSS variables for the player's root. `--color-primary` is overridden too, so
 * everything inside that already draws with the theme primary (the seek bar,
 * the play button) takes the player's control colour instead.
 */
export function playerCssVariables({ roles, backdrop }: PlayerColors): Record<string, string> {
  return {
    "--player-ground": css(backdrop.ground),
    "--player-base": css(backdrop.base),
    "--player-accent": css(backdrop.accent),
    "--player-surface": css(roles.surface),
    "--player-ink": css(roles.ink),
    "--player-primary": css(roles.primary),
    "--player-on-primary": css(roles.onPrimary),
    "--player-primary-container": css(roles.primaryContainer),
    "--player-on-primary-container": css(roles.onPrimaryContainer),
    // The container every top-row button sits on: the surface lifted towards the control colour.
    "--player-tonal": css(mix(roles.surface, roles.primary, 0.16)),
    "--player-tonal-hover": css(mix(roles.surface, roles.primary, 0.26)),
    "--color-primary": css(roles.primary),
    "--color-on-primary": css(roles.onPrimary),
    "--color-on-primary-val": css(roles.onPrimary),
  };
}

/**
 * The sung lyric line's foreground colour, as on Flow for Android:
 * - `artwork`: lifted from the cover's accent swatch with guaranteed contrast
 * - `controls`: matches the player's control primary colour
 * - `neutral`: clean white on dark surfaces, near-black on light surfaces
 */
export function resolveLyricsAccent(
  mode: LyricsColorMode,
  { roles, backdrop, dark }: { roles: Roles; backdrop: BackdropColors; dark: boolean },
): Rgb {
  if (mode === "controls") return roles.primary;
  if (mode === "artwork") {
    return ensureContrastOn(withTone(backdrop.accent, dark ? 84 : 38), roles.surface, 4.5);
  }
  return dark ? WHITE : INK_DARK;
}

/**
 * A switched-on toggle on a surface the player does not own (the dock): the
 * artwork accent, or the plain choice, moved until it reads on that surface.
 */
export function toggleColorsOn(
  surface: Rgb,
  swatches: ArtworkSwatches | null,
  app: ThemeColors,
  artworkControls: boolean,
  plainControls: PlainControlColors,
): { color: string; backgroundColor: string } {
  const dark = luminance(surface) < 0.5;
  let foreground: Rgb;
  if (artworkControls && swatches?.accent) {
    foreground = ensureContrastOn(withTone(swatches.accent, dark ? 80 : 40), surface, 4.5);
  } else if (!artworkControls && plainControls === "monochrome") {
    foreground = dark ? WHITE : BLACK;
  } else {
    foreground = ensureContrastOn(parseHex(app.primary) ?? NEUTRAL_ACCENT, surface, 4.5);
  }
  return { color: css(foreground), backgroundColor: css(foreground, 0.16) };
}

/**
 * The control roles for the mini player's buttons, worked out on the bar's own surface the way the
 * full player works out its own: the cover's colour when artwork colours are on, otherwise the
 * plain choice. Android's mini player draws its controls in the same `controlScheme`.
 */
export function dockControlVariables(
  surface: Rgb,
  swatches: ArtworkSwatches | null,
  app: ThemeColors,
  artworkControls: boolean,
  plainControls: PlainControlColors,
): Record<string, string> {
  const dark = luminance(surface) < 0.5;
  const ink = dark ? WHITE : INK_DARK;
  const roles: Roles = artworkControls
    ? dark
      ? { ...darkRoles(surface, swatches?.accent ?? parseHex(app.primary) ?? NEUTRAL_ACCENT), surface }
      : { ...lightRoles(surface, swatches?.accent ?? parseHex(app.primary) ?? NEUTRAL_ACCENT), surface }
    : plainControls === "app_theme"
      ? appThemeControls({ surface, ink, primary: ink, onPrimary: ink, primaryContainer: ink, onPrimaryContainer: ink }, app)
      : { surface, ink, primary: ink, onPrimary: dark ? BLACK : WHITE, primaryContainer: mix(surface, ink, 0.16), onPrimaryContainer: ink };
  return {
    "--player-primary-container": css(roles.primaryContainer),
    "--player-on-primary-container": css(roles.onPrimaryContainer),
    "--color-primary": css(roles.primary),
    "--color-on-primary": css(roles.onPrimary),
  };
}

/**
 * The surface variables for a panel inside the player drawn in the cover's colour: its surface and
 * the containers on it are the player's surface lifted towards its ink, so rows, tabs and hovers
 * keep their steps on the cover's colour instead of the theme's greys.
 */
export function coverSurfaceVariables({ roles }: PlayerColors): Record<string, string> {
  const step = (amount: number) => css(mix(roles.surface, roles.ink, amount));
  return {
    "--color-surface-container-low": css(roles.surface),
    "--color-surface-container": step(0.06),
    "--color-surface-container-high": step(0.1),
    "--color-surface-container-highest": step(0.15),
    "--color-surface-row": step(0.06),
    "--color-surface-row-hover": step(0.1),
  };
}

