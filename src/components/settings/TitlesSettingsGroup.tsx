import { useEffect, useState } from "react";

import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { useTitlesKeyStatus } from "../../lib/titles/useTitlesKeyStatus";
import { useBoolPref, usePreference } from "../../lib/usePreference";
import { Select } from "../ui/Select";
import { TextInput } from "../ui/TextInput";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SettingItem } from "./SettingItem";
import { SettingsGroup } from "./SettingsGroup";

export function TitlesSettingsGroup() {
  const [enabled, setEnabled] = useBoolPref(SETTINGS.TITLES_ENABLED, false);
  const [savedKey, setSavedKey] = usePreference(SETTINGS.TITLES_TMDB_TOKEN, "");
  const [autoplay, setAutoplay] = useBoolPref(SETTINGS.TITLES_AUTOPLAY_BEST, true);
  const [maxHeight, setMaxHeight] = usePreference(SETTINGS.TITLES_MAX_HEIGHT, "1080");
  const [audio, setAudio] = usePreference(SETTINGS.TITLES_AUDIO, "original");
  const [anilist, setAnilist] = useBoolPref(SETTINGS.TITLES_ANILIST, true);
  const [maxSize, setMaxSize] = usePreference(SETTINGS.TITLES_MAX_SIZE_GB, "0");
  const [draft, setDraft] = useState(savedKey);
  const hasKey = useTitlesKeyStatus(savedKey);

  useEffect(() => setDraft(savedKey), [savedKey]);

  const keyDescription =
    hasKey === false ? getString("settings_titles_tmdb_token_needed") : getString("settings_titles_tmdb_token_desc");

  return (
    <SettingsGroup title={getString("settings_group_titles")}>
      <SettingItem title={getString("settings_titles_enabled")} description={getString("settings_titles_enabled_desc")}>
        <ToggleSwitch checked={enabled} onChange={setEnabled} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_tmdb_token")} description={keyDescription} disabled={!enabled}>
        <TextInput
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={setDraft}
          onBlur={() => {
            if (draft.trim() !== savedKey) setSavedKey(draft.trim());
          }}
          placeholder={getString("settings_titles_tmdb_token_placeholder")}
          aria-label={getString("settings_titles_tmdb_token")}
          disabled={!enabled}
          className="w-64 focus-visible:ring-2 focus-visible:ring-primary"
        />
      </SettingItem>
      <SettingItem title={getString("settings_titles_autoplay")} description={getString("settings_titles_autoplay_desc")} disabled={!enabled}>
        <ToggleSwitch checked={autoplay} onChange={setAutoplay} disabled={!enabled} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_max_height")} description={getString("settings_titles_max_height_desc")} disabled={!enabled}>
        <Select
          value={maxHeight}
          onChange={setMaxHeight}
          disabled={!enabled}
          options={["480", "720", "1080", "2160"].map((value) => ({ value, label: getString("titles_quality_height", Number(value)) }))}
        />
      </SettingItem>
      <SettingItem title={getString("settings_titles_max_size")} description={getString("settings_titles_max_size_desc")} disabled={!enabled}>
        <Select
          value={maxSize}
          onChange={setMaxSize}
          disabled={!enabled}
          options={["0", "2", "5", "10", "20", "50"].map((value) => ({
            value,
            label: value === "0" ? getString("settings_titles_max_size_any") : getString("titles_size_gb", value),
          }))}
        />
      </SettingItem>
      <SettingItem title={getString("settings_titles_audio")} description={getString("settings_titles_audio_desc")} disabled={!enabled}>
        <Select
          value={audio}
          onChange={setAudio}
          disabled={!enabled}
          options={[
            { value: "original", label: getString("settings_titles_audio_original") },
            { value: "dubbed", label: getString("settings_titles_audio_dubbed") },
          ]}
        />
      </SettingItem>
      <SettingItem title={getString("settings_titles_anilist")} description={getString("settings_titles_anilist_desc")} disabled={!enabled}>
        <ToggleSwitch checked={anilist} onChange={setAnilist} disabled={!enabled} />
      </SettingItem>
      <p className="px-4 pb-3 text-xs text-chrome-neutral-500">{getString("titles_tmdb_attribution")}</p>
    </SettingsGroup>
  );
}
