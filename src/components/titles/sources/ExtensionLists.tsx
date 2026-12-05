import { useState } from "react";

import type { ExtensionHealth, ExtensionSummary } from "../../../lib/api/mediaExt";
import { joinIsolated } from "../../../lib/direction";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { mergeOrder, providerLanguages, providersIn } from "../../../lib/titles/providerLanguages";
import { languageLabel } from "../../../lib/titles/searchFilters";
import { useMediaSourcesStore } from "../../../store/useMediaSourcesStore";
import { Button } from "../../ui/Button";
import { Select } from "../../ui/Select";
import { ToggleSwitch } from "../../ui/ToggleSwitch";
import { SettingItem } from "../../settings/SettingItem";
import { SettingsGroup } from "../../settings/SettingsGroup";
import { SortableToggleList } from "../../settings/SortableToggleList";

const HEALTH: Record<ExtensionHealth, StringKey | null> = {
  ok: null,
  empty: "media_sources_health_empty",
  blocked: "media_sources_health_blocked",
  error: "media_sources_health_error",
};

function details(extension: ExtensionSummary): string {
  const health = extension.status ? HEALTH[extension.status] : null;
  return joinIsolated([
    getString("media_sources_version", extension.version),
    extension.languages.length > 0 ? extension.languages.map((l) => l.toUpperCase()).join(", ") : null,
    health ? getString(health) : null,
    extension.browser ? getString("media_sources_uses_browser") : null,
    extension.eval ? getString("media_sources_runs_site_code") : null,
  ]);
}

/** Turns every listed extension on or off; with a language picked, only that language's. */
function BulkButtons({ items, filtered = false }: { items: ExtensionSummary[]; filtered?: boolean }) {
  const setEnabled = useMediaSourcesStore((s) => s.setEnabled);
  const allOn = items.every((e) => e.enabled);
  const label = filtered
    ? getString(allOn ? "media_sources_shown_off" : "media_sources_shown_on", items.length)
    : getString(allOn ? "media_sources_all_off" : "media_sources_all_on");
  return (
    <Button
      type="button"
      variant="tonal"
      size="sm"
      onClick={() => void setEnabled(items.map((e) => e.id), !allOn)}
      className="shrink-0 focus-visible:ring-2 focus-visible:ring-primary"
    >
      {label}
    </Button>
  );
}

/** Providers search the sites, in the user's order; video hosts turn a provider's links into streams. */
export function ExtensionLists() {
  const extensions = useMediaSourcesStore((s) => s.extensions);
  const setEnabled = useMediaSourcesStore((s) => s.setEnabled);
  const setOrder = useMediaSourcesStore((s) => s.setOrder);
  const providers = extensions.filter((e) => e.kind === "provider");
  const [language, setLanguage] = useState("");
  const languages = providerLanguages(providers);
  const shown = providersIn(providers, language);
  const hosts = extensions.filter((e) => e.kind === "extractor");
  const byId = new Map(extensions.map((e) => [e.id, e]));

  return (
    <>
      {providers.length > 0 ? (
        <SettingsGroup title={getString("media_sources_providers")}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <p className="min-w-0 flex-1 text-xs text-chrome-neutral-400">{getString("media_sources_providers_desc")}</p>
            {languages.length > 1 ? (
              <Select
                value={language}
                onChange={setLanguage}
                options={[
                  { value: "", label: getString("media_sources_all_languages") },
                  ...languages.map((l) => ({ value: l.code, label: getString("media_sources_language_count", languageLabel(l.code), l.count) })),
                ]}
                className="w-56"
              />
            ) : null}
            <BulkButtons items={shown} filtered={language !== ""} />
          </div>
          <SortableToggleList
            order={shown.map((e) => e.id)}
            label={getString("media_sources_providers")}
            labelOf={(id) => byId.get(id)?.name ?? id}
            statusOf={(id) => {
              const extension = byId.get(id);
              return extension ? details(extension) : "";
            }}
            isEnabled={(id) => byId.get(id)?.enabled ?? false}
            onReorder={(order) => void setOrder(mergeOrder(providers.map((e) => e.id), order))}
            onToggle={(id, enabled) => void setEnabled([id], enabled)}
          />
        </SettingsGroup>
      ) : null}
      {hosts.length > 0 ? (
        <SettingsGroup title={getString("media_sources_hosts")}>
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <p className="text-xs text-chrome-neutral-400">{getString("media_sources_hosts_desc")}</p>
            <BulkButtons items={hosts} />
          </div>
          {hosts.map((host) => (
            <SettingItem key={host.id} title={host.name} description={details(host)}>
              <ToggleSwitch checked={host.enabled} onChange={(next) => void setEnabled([host.id], next)} />
            </SettingItem>
          ))}
        </SettingsGroup>
      ) : null}
    </>
  );
}
