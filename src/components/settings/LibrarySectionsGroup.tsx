import { getString } from "../../lib/i18n/index";
import { LIBRARY_SECTIONS, toggledHiddenSections, useHiddenLibrarySections } from "../../lib/librarySections";
import { SETTINGS } from "../../lib/settings/schema";
import { useTitlesEnabled } from "../../lib/titles/useTitlesEnabled";
import { usePreference } from "../../lib/usePreference";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SettingItem } from "./SettingItem";
import { SettingsGroup } from "./SettingsGroup";

/** A switch for each shelf of the Library page. */
export function LibrarySectionsGroup() {
  const hidden = useHiddenLibrarySections();
  const [, setRaw] = usePreference(SETTINGS.HIDDEN_LIBRARY_SECTIONS);
  // A switch for a section that can't show would do nothing.
  const titlesEnabled = useTitlesEnabled();
  const sections = LIBRARY_SECTIONS.filter((section) => titlesEnabled || section.id !== "TITLES_WATCHLIST");

  return (
    // Search finds this group by its title, as its rows are named after the Library's sections.
    <div data-setting-title={getString("settings_group_library_sections")}>
      <SettingsGroup title={getString("settings_group_library_sections")}>
        {sections.map((section) => (
          <SettingItem key={section.id} title={getString(section.title)}>
            <ToggleSwitch
              checked={!hidden.has(section.id)}
              onChange={(shown) => setRaw(toggledHiddenSections(hidden, section.id, !shown))}
            />
          </SettingItem>
        ))}
      </SettingsGroup>
    </div>
  );
}
