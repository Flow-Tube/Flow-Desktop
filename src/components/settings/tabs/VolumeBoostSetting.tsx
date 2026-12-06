import { useState } from 'react';
import { SettingItem } from '../SettingItem';
import { ToggleSwitch } from '../../ui/ToggleSwitch';
import { Button } from '../../ui/Button';
import { useBoolPref } from '../../../lib/usePreference';
import { getString } from '../../../lib/i18n/index';
import { SETTINGS } from '../../../lib/settings/schema';
import { IS_LINUX_RUNTIME } from '../../../lib/platform';
import { retryVideoEq } from '../../../lib/audio/mediaEqEngine';
import { useVideoEqAvailable } from '../../../lib/audio/useVideoEqAvailable';

/** Volume boost needs WebAudio; where it failed the switch reads off and the check can run again. */
export function VolumeBoostSetting() {
  const [volumeBoost, setVolumeBoost] = useBoolPref(SETTINGS.ALLOW_VOLUME_BOOST, false);
  const available = useVideoEqAvailable();
  const [checking, setChecking] = useState(false);

  const tryAgain = async () => {
    setChecking(true);
    try {
      await retryVideoEq();
    } finally {
      setChecking(false);
    }
  };

  return (
    <SettingItem
      title={getString('settings_volume_boost')}
      description={getString(available ? 'settings_volume_boost_desc' : 'settings_volume_boost_unavailable')}
    >
      <div className="flex items-center gap-3">
        {/* Linux keeps video off WebAudio on purpose, so there is nothing to try again there. */}
        {!available && !IS_LINUX_RUNTIME && (
          <Button variant="secondary" size="sm" onClick={tryAgain} disabled={checking}>
            {getString(checking ? 'settings_volume_boost_checking' : 'settings_volume_boost_try_again')}
          </Button>
        )}
        <ToggleSwitch checked={volumeBoost && available} onChange={setVolumeBoost} disabled={!available} />
      </div>
    </SettingItem>
  );
}
