import { FolderOpen, Eraser } from 'lucide-react';

import { SettingsGroup } from '../SettingsGroup';
import { SettingItem } from '../SettingItem';
import { Button } from '../../ui/Button';
import { getString } from '../../../lib/i18n/index';
import { confirmAction } from '../../../lib/dialogs';
import { usePortableInfo } from '../../../lib/usePortableInfo';
import { removePortableTraces, revealPortableFolder } from '../../../lib/api/portable';
import { useUiStore } from '../../../store/useUiStore';

/** Settings > About for the portable Windows copy: its folder, and leaving no trace behind. */
export function PortableGroup() {
  const info = usePortableInfo();
  const showToast = useUiStore((state) => state.showToast);
  if (!info) return null;

  const openFolder = async () => {
    try {
      await revealPortableFolder();
    } catch {
      showToast({ message: getString('settings_portable_open_failed'), variant: 'error' });
    }
  };

  const removeTraces = async () => {
    const confirmed = await confirmAction({
      title: getString('settings_portable_remove_title'),
      message: getString('settings_portable_remove_body'),
      icon: Eraser,
      confirmLabel: getString('settings_portable_remove_confirm'),
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await removePortableTraces();
    } catch {
      showToast({ message: getString('settings_portable_remove_failed'), variant: 'error' });
    }
  };

  return (
    <SettingsGroup title={getString('settings_group_portable')}>
      <SettingItem title={getString('settings_portable_folder')} description={info.folder}>
        <Button variant="secondary" size="sm" onClick={() => void openFolder()}>
          <FolderOpen size={14} />
          {getString('settings_portable_open')}
        </Button>
      </SettingItem>
      <SettingItem title={getString('settings_portable_remove')} description={getString('settings_portable_remove_desc')}>
        <Button variant="destructive" size="sm" onClick={() => void removeTraces()}>
          <Eraser size={14} />
          {getString('settings_portable_remove_button')}
        </Button>
      </SettingItem>
    </SettingsGroup>
  );
}
