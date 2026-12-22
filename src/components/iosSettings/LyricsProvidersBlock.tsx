import { getString } from "../../lib/i18n/index";
import {
  getOrderedProviders,
  isProviderEnabled,
  parseProviderEnabledStates,
  serializeProviderEnabledStates,
} from "../../lib/lyrics/registry";
import { serializeProviderOrder } from "../../lib/lyrics/providerOrder";
import { lyricsSourceLabel } from "../../lib/lyrics/offline";
import { SETTINGS } from "../../lib/settings/schema";
import { usePreference } from "../../lib/usePreference";
import { SettingsGroup } from "../settings/SettingsGroup";
import { SortableToggleList } from "../settings/SortableToggleList";

/** Where lyrics come from, in the order they are asked. */
export function LyricsProvidersBlock() {
  const [order, setOrder] = usePreference(SETTINGS.LYRICS_PROVIDER_ORDER, "");
  const [enabledRaw, setEnabledRaw] = usePreference(SETTINGS.LYRICS_PROVIDER_ENABLED_STATES, "{}");
  const providers = getOrderedProviders(order);
  const enabledStates = parseProviderEnabledStates(enabledRaw);

  return (
    <SettingsGroup title={getString("settings_lyrics_ordered")}>
      <SortableToggleList
        order={providers.map((provider) => provider.name)}
        label={getString("settings_lyrics_providers")}
        labelOf={lyricsSourceLabel}
        statusOf={(_, enabled) => getString(enabled ? "settings_lyrics_provider_enabled" : "settings_lyrics_provider_disabled")}
        isEnabled={(name) => isProviderEnabled(enabledStates, name)}
        onReorder={(next) => setOrder(serializeProviderOrder(next))}
        onToggle={(name, enabled) => setEnabledRaw(serializeProviderEnabledStates({ ...enabledStates, [name]: enabled }))}
      />
    </SettingsGroup>
  );
}
