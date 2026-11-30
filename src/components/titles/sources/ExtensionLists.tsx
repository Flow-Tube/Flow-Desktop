import type { ExtensionHealth, ExtensionSummary } from "../../../lib/api/mediaExt";
import { joinIsolated } from "../../../lib/direction";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { useMediaSourcesStore } from "../../../store/useMediaSourcesStore";
import { Button } from "../../ui/Button";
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

function BulkButtons({ items }: { items: ExtensionSummary[] }) {
  const setEnabled = useMediaSourcesStore((s) => s.setEnabled);
  const allOn = items.every((e) => e.enabled);
  return (
    <Button
      type="button"
      variant="tonal"
      size="sm"
      onClick={() => void setEnabled(items.map((e) => e.id), !allOn)}
    >
      {getString(allOn ? "media_sources_all_off" : "media_sources_all_on")}
    </Button>
  );
}

/** Providers search the sites, in the user's order; video hosts turn a provider's links into streams. */
export function ExtensionLists() {
  const extensions = useMediaSourcesStore((s) => s.extensions);
  const setEnabled = useMediaSourcesStore((s) => s.setEnabled);
  const setOrder = useMediaSourcesStore((s) => s.setOrder);
  const providers = extensions.filter((e) => e.kind === "provider");
  const hosts = extensions.filter((e) => e.kind === "extractor");
  const byId = new Map(extensions.map((e) => [e.id, e]));

  return (
    <>
      {providers.length > 0 ? (
        <SettingsGroup title={getString("media_sources_providers")}>
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <p className="text-xs text-chrome-neutral-400">{getString("media_sources_providers_desc")}</p>
            <BulkButtons items={providers} />
          </div>
          <SortableToggleList
            order={providers.map((e) => e.id)}
            label={getString("media_sources_providers")}
            labelOf={(id) => byId.get(id)?.name ?? id}
            statusOf={(id) => {
              const extension = byId.get(id);
              return extension ? details(extension) : "";
            }}
            isEnabled={(id) => byId.get(id)?.enabled ?? false}
            onReorder={(order) => void setOrder(order)}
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
