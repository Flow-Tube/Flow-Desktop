import { getString } from "../../../lib/i18n/index";
import { SETTINGS } from "../../../lib/settings/schema";
import { useBoolPref } from "../../../lib/usePreference";
import { ToggleSwitch } from "../../ui/ToggleSwitch";
import { SettingItem } from "../../settings/SettingItem";
import { SettingsGroup } from "../../settings/SettingsGroup";

/** Optional outside services for Movies & TV, beside SponsorBlock and DeArrow. */
export function TitlesExtrasSettings() {
  const [openSubtitles, setOpenSubtitles] = useBoolPref(SETTINGS.TITLES_OPENSUBTITLES, true);
  const [skips, setSkips] = useBoolPref(SETTINGS.TITLES_SKIPS, true);
  const [autoSkip, setAutoSkip] = useBoolPref(SETTINGS.TITLES_AUTO_SKIP, false);
  return (
    <SettingsGroup title={getString("settings_group_titles_extras")}>
      <SettingItem title={getString("settings_titles_opensubtitles")} description={getString("settings_titles_opensubtitles_desc")}>
        <ToggleSwitch checked={openSubtitles} onChange={setOpenSubtitles} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_skips")} description={getString("settings_titles_skips_desc")}>
        <ToggleSwitch checked={skips} onChange={setSkips} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_auto_skip")} description={getString("settings_titles_auto_skip_desc")} disabled={!skips}>
        <ToggleSwitch checked={autoSkip} onChange={setAutoSkip} disabled={!skips} />
      </SettingItem>
    </SettingsGroup>
  );
}
