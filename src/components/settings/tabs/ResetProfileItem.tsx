import { RotateCcw } from 'lucide-react';
import { SettingItem } from '../SettingItem';
import { Button } from '../../ui/Button';
import { getString } from '../../../lib/i18n/index';
import { askToResetProfile } from '../../../lib/profiles/resetProfile';

export function ResetProfileItem() {
  return (
    <SettingItem title={getString('settings_reset_profile')} description={getString('settings_reset_profile_desc')}>
      <Button variant="destructive" size="sm" onClick={() => void askToResetProfile()}>
        <RotateCcw size={14} />
        {getString('settings_reset_profile_action')}
      </Button>
    </SettingItem>
  );
}
