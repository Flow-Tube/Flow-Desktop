import { SettingItem } from '../SettingItem';
import { Select } from '../../ui/Select';
import { usePreference } from '../../../lib/usePreference';
import { getString } from '../../../lib/i18n/index';
import { SETTINGS } from '../../../lib/settings/schema';
import { STREAM_CLIENTS, streamClient } from '../../../lib/player/streamClient';

export function StreamClientSetting() {
  const [stored, setClient] = usePreference(SETTINGS.STREAM_CLIENT);
  const client = streamClient(stored);
  return (
    <SettingItem
      title={getString('settings_stream_client')}
      description={
        <>
          <p>{getString('settings_stream_client_desc')}</p>
          <p className="mt-1">{getString(`stream_client_${client}_note`)}</p>
        </>
      }
    >
      <Select
        value={client}
        onChange={setClient}
        options={STREAM_CLIENTS.map((value) => ({ value, label: getString(`stream_client_${value}`) }))}
      />
    </SettingItem>
  );
}
