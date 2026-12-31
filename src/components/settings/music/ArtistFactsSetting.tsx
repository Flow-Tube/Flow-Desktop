import { SettingItem } from '../SettingItem';
import { ToggleSwitch } from '../../ui/ToggleSwitch';
import { getString } from '../../../lib/i18n/index';
import { SETTINGS } from '../../../lib/settings/schema';
import { useBoolPref } from '../../../lib/usePreference';

export function ArtistFactsSetting() {
  const [enabled, setEnabled] = useBoolPref(SETTINGS.MUSIC_ARTIST_FACTS);

  return (
    <SettingItem
      title={getString('settings_music_artist_facts')}
      description={getString('settings_music_artist_facts_desc')}
    >
      <ToggleSwitch checked={enabled} onChange={setEnabled} />
    </SettingItem>
  );
}
