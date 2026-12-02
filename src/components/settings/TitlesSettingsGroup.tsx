import { useEffect, useState } from "react";

import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { useTitlesKeyStatus } from "../../lib/titles/useTitlesKeyStatus";
import { useBoolPref, usePreference } from "../../lib/usePreference";
import { TextInput } from "../ui/TextInput";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SettingItem } from "./SettingItem";
import { SettingsGroup } from "./SettingsGroup";

export function TitlesSettingsGroup() {
  const [enabled, setEnabled] = useBoolPref(SETTINGS.TITLES_ENABLED, false);
  const [savedKey, setSavedKey] = usePreference(SETTINGS.TITLES_TMDB_TOKEN, "");
  const [anilist, setAnilist] = useBoolPref(SETTINGS.TITLES_ANILIST, true);
  const [spoilers, setSpoilers] = useBoolPref(SETTINGS.TITLES_SPOILER_BLUR, false);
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
      <SettingItem title={getString("settings_titles_anilist")} description={getString("settings_titles_anilist_desc")} disabled={!enabled}>
        <ToggleSwitch checked={anilist} onChange={setAnilist} disabled={!enabled} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_spoiler_blur")} description={getString("settings_titles_spoiler_blur_desc")} disabled={!enabled}>
        <ToggleSwitch checked={spoilers} onChange={setSpoilers} disabled={!enabled} />
      </SettingItem>
      <p className="px-4 pb-3 text-xs text-chrome-neutral-500">{getString("titles_tmdb_attribution")}</p>
    </SettingsGroup>
  );
}
