import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

/** How Subscriptions sorts channels into filters: groups (as before tags existed), tags, or both. */
export type OrganizeMode = "groups" | "tags" | "both";

export const showsGroups = (mode: OrganizeMode): boolean => mode !== "tags";
export const showsTags = (mode: OrganizeMode): boolean => mode !== "groups";

export function useOrganizeMode(): OrganizeMode {
  const value = useAppSettingsStore((state) => state.values[SETTINGS.SUBS_ORGANIZE_MODE]);
  return value === "tags" || value === "both" ? value : "groups";
}
