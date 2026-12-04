import { SettingsGroup } from '../SettingsGroup';
import { SettingItem } from '../SettingItem';
import { ToggleSwitch } from '../../ui/ToggleSwitch';
import { MusicTraySetting } from '../MusicTraySetting';
import { MusicAudioSettings } from '../music/MusicAudioSettings';
import { MusicHomeSettings } from '../music/MusicHomeSettings';
import { MusicNowPlayingSettings } from '../music/MusicNowPlayingSettings';
import { MusicMiniPlayerSettings } from '../music/MusicMiniPlayerSettings';
import { MusicPlaybackSettings } from '../music/MusicPlaybackSettings';
import { ScrobblingSection } from '../../scrobbling/ScrobblingSection';
import { useBoolPref } from '../../../lib/usePreference';
import { SETTINGS } from '../../../lib/settings/schema';
import { getString } from '../../../lib/i18n/index';

/** Every music setting in one place, grouped the way Flow for Android groups them. */
export function MusicTab() {
  const [musicContent, setMusicContent] = useBoolPref(SETTINGS.MUSIC_CONTENT_ENABLED, true);

  return (
    <div className="space-y-6 pb-8">
      <SettingsGroup title={getString('music')}>
        <SettingItem title={getString('settings_show_music_content')} description={getString('settings_show_music_content_desc')}>
          <ToggleSwitch checked={musicContent} onChange={setMusicContent} />
        </SettingItem>
      </SettingsGroup>
      <MusicPlaybackSettings />
      <MusicAudioSettings />
      <MusicNowPlayingSettings />
      <MusicMiniPlayerSettings />
      <MusicHomeSettings />
      <SettingsGroup title={getString('settings_group_music_integrations')}>
        <MusicTraySetting />
      </SettingsGroup>
      <ScrobblingSection />
    </div>
  );
}
