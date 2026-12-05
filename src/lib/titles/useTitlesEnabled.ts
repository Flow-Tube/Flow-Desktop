import { SETTINGS } from "../settings/schema";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";

/** Movies & TV (beta) is off until the user turns it on. */
export function useTitlesEnabled(): boolean {
  return useAppSettingsStore((state) => state.values[SETTINGS.TITLES_ENABLED] === "true");
}
