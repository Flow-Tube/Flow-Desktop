import { useEffect, useState } from "react";

import { getPlural, getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { useCertifications } from "../../lib/titles/useCertifications";
import { useHideWatchedRows } from "../../lib/titles/hiddenTitles";
import { useHideFiller } from "../../lib/titles/filler";
import { useTitlesStore } from "../../store/useTitlesStore";
import { useTitlesKeyStatus } from "../../lib/titles/useTitlesKeyStatus";
import { useBoolPref, usePreference } from "../../lib/usePreference";
import { Select } from "../ui/Select";
import { TextInput } from "../ui/TextInput";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { ServicesPicker } from "../titles/services/ServicesPicker";
import { useMyServices } from "../../lib/titles/myServices";
import { Button } from "../ui/Button";
import { SettingItem } from "./SettingItem";
import { SettingsGroup } from "./SettingsGroup";

export function TitlesSettingsGroup() {
  const [enabled, setEnabled] = useBoolPref(SETTINGS.TITLES_ENABLED, false);
  const [savedKey, setSavedKey] = usePreference(SETTINGS.TITLES_TMDB_TOKEN, "");
  const [anilist, setAnilist] = useBoolPref(SETTINGS.TITLES_ANILIST, true);
  const [spoilers, setSpoilers] = useBoolPref(SETTINGS.TITLES_SPOILER_BLUR, false);
  const hideWatched = useHideWatchedRows();
  const [hideWatchedEpisodes, setHideWatchedEpisodes] = useBoolPref(SETTINGS.TITLES_HIDE_WATCHED, false);
  const [hideFiller, setHideFiller] = useHideFiller();
  const changeHideFiller = (on: boolean) => {
    setHideFiller(on);
    // Continue watching's next episode moves past filler, or back onto it.
    if (useTitlesStore.getState().continueItems) void useTitlesStore.getState().loadContinue();
  };
  const [showAdult, setShowAdult] = useBoolPref(SETTINGS.TITLES_SHOW_ADULT, true);
  const [maxRating, setMaxRating] = usePreference(SETTINGS.TITLES_MAX_RATING, "");
  const ratings = useCertifications(enabled);
  const [draft, setDraft] = useState(savedKey);
  const services = useMyServices();
  const [pickingServices, setPickingServices] = useState(false);
  const hasKey = useTitlesKeyStatus(savedKey);

  useEffect(() => setDraft(savedKey), [savedKey]);

  // A limit saved under another content country stays listed until it is changed.
  const ratingChoices = [
    { value: "", label: getString("settings_titles_max_rating_none") },
    ...(maxRating && !ratings.some((r) => r.certification === maxRating) ? [{ value: maxRating, label: maxRating }] : []),
    ...ratings.map((r) => ({ value: r.certification, label: r.certification })),
  ];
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
      <SettingItem title={getString("settings_titles_show_adult")} description={getString("settings_titles_show_adult_desc")} disabled={!enabled}>
        <ToggleSwitch checked={showAdult} onChange={setShowAdult} disabled={!enabled} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_max_rating")} description={getString("settings_titles_max_rating_desc")} disabled={!enabled}>
        <Select value={maxRating} onChange={setMaxRating} options={ratingChoices} disabled={!enabled} className="w-40" />
      </SettingItem>
      <SettingItem
        title={getString("titles_services_title")}
        description={
          services.chosen
            ? getPlural("titles_services_count", services.ids.size)
            : getString("titles_services_desc")
        }
        disabled={!enabled}
      >
        <Button type="button" variant="tonal" size="sm" disabled={!enabled} onClick={() => setPickingServices(true)}>
          {getString("titles_services_choose")}
        </Button>
      </SettingItem>
      {pickingServices && <ServicesPicker onClose={() => setPickingServices(false)} />}
      <SettingItem title={getString("settings_titles_spoiler_blur")} description={getString("settings_titles_spoiler_blur_desc")} disabled={!enabled}>
        <ToggleSwitch checked={spoilers} onChange={setSpoilers} disabled={!enabled} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_hide_watched_rows")} description={getString("settings_titles_hide_watched_rows_desc")} disabled={!enabled}>
        <ToggleSwitch checked={hideWatched.on} onChange={hideWatched.setOn} disabled={!enabled} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_hide_watched_episodes")} description={getString("settings_titles_hide_watched_episodes_desc")} disabled={!enabled}>
        <ToggleSwitch checked={hideWatchedEpisodes} onChange={setHideWatchedEpisodes} disabled={!enabled} />
      </SettingItem>
      <SettingItem title={getString("titles_hide_filler")} description={getString("settings_titles_hide_filler_desc")} disabled={!enabled}>
        <ToggleSwitch checked={hideFiller} onChange={changeHideFiller} disabled={!enabled} />
      </SettingItem>
      <p className="px-4 pb-3 text-xs text-chrome-neutral-500">{getString("titles_tmdb_attribution")}</p>
    </SettingsGroup>
  );
}
