import { FolderOpen, RotateCcw } from "lucide-react";

import { pickFolder } from "../../lib/dialogs";
import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { useTitlesEnabled } from "../../lib/titles/useTitlesEnabled";
import { useBoolPref, usePreference } from "../../lib/usePreference";
import { Button } from "../ui/Button";
import { Select } from "../ui/Select";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SettingItem } from "./SettingItem";
import { SettingsGroup } from "./SettingsGroup";

/** Quality and codecs > Movies & TV downloads: where they go, their quality, subtitles and clean-up. */
export function TitlesDownloadSettingsGroup() {
  const enabled = useTitlesEnabled();
  const [folder, setFolder] = usePreference(SETTINGS.TITLES_DOWNLOAD_LOCATION, "");
  const [height, setHeight] = usePreference(SETTINGS.TITLES_DOWNLOAD_HEIGHT, "1080");
  const [subtitles, setSubtitles] = useBoolPref(SETTINGS.TITLES_DOWNLOAD_SUBTITLES, true);
  const [deleteWatched, setDeleteWatched] = useBoolPref(SETTINGS.TITLES_DOWNLOAD_DELETE_WATCHED, false);
  if (!enabled) return null;
  return (
    <SettingsGroup title={getString("settings_group_titles_downloads")}>
      <SettingItem title={getString("settings_titles_download_folder")} description={folder || getString("settings_titles_download_folder_desc")}>
        <div className="flex items-center gap-2">
          {folder ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setFolder("")} aria-label={getString("settings_titles_download_folder_reset")} title={getString("settings_titles_download_folder_reset")} className="focus-visible:ring-2 focus-visible:ring-primary">
              <RotateCcw size={15} />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="tonal"
            size="sm"
            onClick={() =>
              void pickFolder(getString("settings_titles_download_folder")).then((path) => {
                if (path) setFolder(path);
              })
            }
            className="focus-visible:ring-2 focus-visible:ring-primary"
          >
            <FolderOpen size={15} />
            {getString("download_folder_change")}
          </Button>
        </div>
      </SettingItem>
      <SettingItem title={getString("settings_titles_download_height")} description={getString("settings_titles_download_height_desc")}>
        <Select
          value={height}
          onChange={setHeight}
          options={["480", "720", "1080", "2160"].map((value) => ({ value, label: getString("titles_quality_height", Number(value)) }))}
        />
      </SettingItem>
      <SettingItem title={getString("settings_titles_download_subtitles")} description={getString("settings_titles_download_subtitles_desc")}>
        <ToggleSwitch checked={subtitles} onChange={setSubtitles} />
      </SettingItem>
      <SettingItem title={getString("settings_titles_download_delete_watched")} description={getString("settings_titles_download_delete_watched_desc")}>
        <ToggleSwitch checked={deleteWatched} onChange={setDeleteWatched} />
      </SettingItem>
    </SettingsGroup>
  );
}
