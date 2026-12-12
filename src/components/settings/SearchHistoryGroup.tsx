import { clearSearchHistoryAfterAsking } from '../../lib/clearSearchHistory';
import { getString, type StringKey } from '../../lib/i18n/index';
import { recapQueriesCleared } from '../../lib/recap/recapQueue';
import { CATEGORY_LABEL_KEYS } from '../../lib/searchFilterOptions';
import { isSearchTabEnabled, SEARCH_TABS } from '../../lib/searchFilterState';
import { SETTINGS } from '../../lib/settings/schema';
import { useMusicEnabled } from '../../lib/useMusicContent';
import { useBoolPref, useNumberPref, usePreference } from '../../lib/usePreference';
import { useShortsEnabled } from '../../lib/useShortsContent';
import { useSearchHistoryStore, useTitleSearchHistoryStore } from '../../store/useSearchHistoryStore';
import { Button } from '../ui/Button';
import { Select } from '../ui/Select';
import { ToggleSwitch } from '../ui/ToggleSwitch';
import { SettingItem } from './SettingItem';
import { SettingsGroup } from './SettingsGroup';

const HISTORY_SIZES = [25, 50, 100, 200, 500];
const RETENTION_PERIODS: readonly (readonly [number, StringKey])[] = [
  [7, 'settings_retention_one_week'],
  [30, 'settings_retention_one_month'],
  [90, 'settings_retention_three_months'],
  [180, 'settings_retention_six_months'],
  [365, 'settings_retention_one_year'],
];

/** What Flow keeps of your watching and searching, and for how long. */
export function SearchHistoryGroup() {
  const [pausedHistory, setPausedHistory] = useBoolPref(SETTINGS.PAUSE_WATCH_HISTORY, false);
  const [saveSearches, setSaveSearches] = useBoolPref(SETTINGS.SEARCH_HISTORY_ENABLED, true);
  const [suggestions, setSuggestions] = useBoolPref(SETTINGS.SEARCH_SUGGESTIONS_ENABLED, true);
  const [defaultTab, setDefaultTab] = usePreference(SETTINGS.DEFAULT_SEARCH_TAB, 'all');
  const shortsEnabled = useShortsEnabled();
  const musicEnabled = useMusicEnabled();
  const tabs = SEARCH_TABS.filter((tab) => isSearchTabEnabled(tab, shortsEnabled, musicEnabled));
  const [maxSize, setMaxSize] = useNumberPref(SETTINGS.SEARCH_HISTORY_MAX_SIZE, 50);
  const [autoDelete, setAutoDelete] = useBoolPref(SETTINGS.AUTO_DELETE_SEARCH_HISTORY, false);
  const [retention, setRetention] = useNumberPref(SETTINGS.SEARCH_HISTORY_RETENTION_DAYS, 90);
  const trimTo = useSearchHistoryStore((state) => state.trimTo);
  const trimTitlesTo = useTitleSearchHistoryStore((state) => state.trimTo);

  const handleMaxSize = (value: string) => {
    setMaxSize(Number(value));
    trimTo(Number(value));
    trimTitlesTo(Number(value));
  };

  // Both switches pause what the stored settings turn on, so the keys Flow for Android reads stay as they are.
  const handlePauseSearches = (paused: boolean) => {
    setSaveSearches(!paused);
    if (paused) recapQueriesCleared();
  };

  return (
    <SettingsGroup title={getString('settings_group_search_history')}>
      <SettingItem title={getString('settings_pause_watch_history')} description={getString('settings_pause_watch_history_desc')}>
        <ToggleSwitch checked={pausedHistory} onChange={setPausedHistory} />
      </SettingItem>
      <SettingItem title={getString('settings_pause_search_history')} description={getString('settings_pause_search_history_desc')}>
        <ToggleSwitch checked={!saveSearches} onChange={handlePauseSearches} />
      </SettingItem>
      <SettingItem title={getString('settings_pause_search_suggestions')} description={getString('settings_pause_search_suggestions_desc')}>
        <ToggleSwitch checked={!suggestions} onChange={(paused) => setSuggestions(!paused)} />
      </SettingItem>
      <SettingItem title={getString('settings_default_search_tab')} description={getString('settings_default_search_tab_desc')}>
        <Select
          value={tabs.find((tab) => tab === defaultTab) ?? 'all'}
          onChange={setDefaultTab}
          options={tabs.map((value) => ({ value, label: getString(CATEGORY_LABEL_KEYS[value]) }))}
        />
      </SettingItem>
      <SettingItem title={getString('settings_search_history_size')} disabled={!saveSearches}>
        <Select
          value={String(maxSize)}
          onChange={handleMaxSize}
          disabled={!saveSearches}
          options={HISTORY_SIZES.map((size) => ({ value: String(size), label: getString('settings_search_history_size_option', size) }))}
        />
      </SettingItem>
      <SettingItem
        title={getString('settings_auto_delete_search_history')}
        description={getString(autoDelete ? 'settings_auto_delete_search_history_on' : 'settings_auto_delete_search_history_off')}
        disabled={!saveSearches}
      >
        <ToggleSwitch checked={autoDelete} onChange={setAutoDelete} disabled={!saveSearches} />
      </SettingItem>
      <SettingItem title={getString('settings_search_history_retention')} disabled={!saveSearches || !autoDelete}>
        <Select
          value={String(retention)}
          onChange={(value) => setRetention(Number(value))}
          disabled={!saveSearches || !autoDelete}
          options={RETENTION_PERIODS.map(([days, label]) => ({ value: String(days), label: getString(label) }))}
        />
      </SettingItem>
      <SettingItem title={getString('settings_clear_search_history')} description={getString('settings_clear_search_history_desc')}>
        <Button type="button" variant="secondary" size="sm" onClick={() => void clearSearchHistoryAfterAsking()}>
          {getString('clear')}
        </Button>
      </SettingItem>
    </SettingsGroup>
  );
}
