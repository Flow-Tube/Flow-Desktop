import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { useTitlesEnabled } from "../../lib/titles/useTitlesEnabled";
import { useBoolPref, usePreference } from "../../lib/usePreference";
import { Select } from "../ui/Select";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SettingItem } from "./SettingItem";
import { SettingsGroup } from "./SettingsGroup";

/** Quality and codecs > Movies & TV: how its sources are picked and played, while it is on. */
export function TitlesPlaybackSettingsGroup() {
  const enabled = useTitlesEnabled();
  const [autoplay, setAutoplay] = useBoolPref(SETTINGS.TITLES_AUTOPLAY_BEST, true);
  const [maxHeight, setMaxHeight] = usePreference(SETTINGS.TITLES_MAX_HEIGHT, "1080");
  const [audio, setAudio] = usePreference(SETTINGS.TITLES_AUDIO, "original");
  const [maxSize, setMaxSize] = usePreference(SETTINGS.TITLES_MAX_SIZE_GB, "0");
  const [myLanguages, setMyLanguages] = useBoolPref(SETTINGS.TITLES_SOURCES_MY_LANGUAGES, true);
  if (!enabled) return null;
  return (
    <SettingsGroup title={getString("settings_group_titles")}>
      <SettingItem title={getString("settings_titles_autoplay")} description={getString("settings_titles_autoplay_desc")}>
        <ToggleSwitch checked={autoplay} onChange={setAutoplay} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_max_height")} description={getString("settings_titles_max_height_desc")}>
        <Select
          value={maxHeight}
          onChange={setMaxHeight}
          options={["480", "720", "1080", "2160"].map((value) => ({ value, label: getString("titles_quality_height", Number(value)) }))}
        />
      </SettingItem>
      <SettingItem title={getString("settings_titles_audio")} description={getString("settings_titles_audio_desc")}>
        <Select
          value={audio}
          onChange={setAudio}
          options={[
            { value: "original", label: getString("settings_titles_audio_original") },
            { value: "dubbed", label: getString("settings_titles_audio_dubbed") },
          ]}
        />
      </SettingItem>
      <SettingItem title={getString("settings_titles_max_size")} description={getString("settings_titles_max_size_desc")}>
        <Select
          value={maxSize}
          onChange={setMaxSize}
          options={["0", "2", "5", "10", "20", "50"].map((value) => ({
            value,
            label: value === "0" ? getString("settings_titles_max_size_any") : getString("titles_size_gb", value),
          }))}
        />
      </SettingItem>
      <SettingItem title={getString("settings_titles_my_languages")} description={getString("settings_titles_my_languages_desc")}>
        <ToggleSwitch checked={myLanguages} onChange={setMyLanguages} />
      </SettingItem>
    </SettingsGroup>
  );
}
