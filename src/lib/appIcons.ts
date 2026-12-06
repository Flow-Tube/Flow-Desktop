import type { StringKey } from "./i18n/index";

/**
 * Settings > Appearance > App icon (#802): the app's own icon, then Flow for Android's launcher
 * icons in its order and with its names. The backend's list is in
 * `src-tauri/src/services/app_icon.rs`; a test there keeps the two equal, so keep one per line.
 */
export const APP_ICONS = [
  { id: "default", name: "app_icon_default" },
  { id: "flow_red", name: "icon_name_flow_red" },
  { id: "flow_light", name: "icon_name_flow_light" },
  { id: "flow_play", name: "icon_name_flow_play" },
  { id: "amoled", name: "icon_name_amoled" },
  { id: "monochrome", name: "icon_name_monochrome" },
  { id: "ghost", name: "icon_name_ghost" },
  { id: "material_you", name: "icon_name_dynamic" },
  { id: "material_sky", name: "icon_name_material_sky" },
  { id: "material_mint", name: "icon_name_material_mint" },
  { id: "expressive_scallop", name: "icon_name_expressive_scallop" },
  { id: "expressive_segmented", name: "icon_name_expressive_segmented" },
  { id: "expressive_play", name: "icon_name_expressive_play" },
  { id: "expressive_sky", name: "icon_name_expressive_sky" },
  { id: "expressive_mint", name: "icon_name_expressive_mint" },
  { id: "expressive_cookie", name: "icon_name_expressive_cookie" },
  { id: "expressive_oval", name: "icon_name_expressive_oval" },
  { id: "expressive_pill", name: "icon_name_expressive_pill" },
] as const satisfies readonly { id: string; name: StringKey }[];

export type AppIconId = (typeof APP_ICONS)[number]["id"];

export const APP_ICON_IDS: readonly AppIconId[] = APP_ICONS.map((icon) => icon.id);

export function readAppIcon(raw: string | undefined): AppIconId {
  return APP_ICON_IDS.find((id) => id === raw) ?? "default";
}

const PREVIEWS = import.meta.glob<string>("../assets/app-icons/*.svg", { eager: true, query: "?url", import: "default" });

/** The picture a nightly build shows has the nightly badge, as on Android. */
export function appIconPreview(id: AppIconId, nightly: boolean): string | undefined {
  return PREVIEWS[`../assets/app-icons/${id}${nightly ? "-nightly" : ""}.svg`];
}
