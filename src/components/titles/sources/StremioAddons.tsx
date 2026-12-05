import { useState } from "react";
import { Puzzle, Trash2 } from "lucide-react";

import { normalizeBackendError } from "../../../lib/api/errors";
import { previewStremioAddon, type AddedStremioAddon } from "../../../lib/api/mediaExt";
import { joinIsolated } from "../../../lib/direction";
import { getString } from "../../../lib/i18n/index";
import { useStremioAddons } from "../../../lib/titles/useStremioAddons";
import { useConfirmStore } from "../../../store/useConfirmStore";
import { useUiStore } from "../../../store/useUiStore";
import { SettingItem } from "../../settings/SettingItem";
import { SettingsGroup } from "../../settings/SettingsGroup";
import { Button } from "../../ui/Button";
import { TextInput } from "../../ui/TextInput";
import { ToggleSwitch } from "../../ui/ToggleSwitch";

const ROW_BUTTON =
  "grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** The message a failed add-on link shows: the backend words it for the user. */
function addonError(caught: unknown): string {
  const error = normalizeBackendError(caught);
  return error.kind === "validation" || error.kind === "network" ? error.message : getString("stremio_add_failed");
}

function AddonRow({ addon, onToggle, onRemove }: { addon: AddedStremioAddon; onToggle: (on: boolean) => void; onRemove: () => void }) {
  return (
    <SettingItem title={addon.name} description={joinIsolated([getString("media_sources_version", addon.version), addon.host])}>
      <div className="flex items-center gap-2">
        <ToggleSwitch checked={addon.enabled} onChange={onToggle} />
        <button type="button" onClick={onRemove} aria-label={getString("media_sources_remove_named", addon.name)} title={getString("media_sources_remove")} className={ROW_BUTTON}>
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </SettingItem>
  );
}

/** Settings > Media sources > Stremio add-ons: paste an add-on's link, see what it is, add it. */
export function StremioAddons() {
  const { addons, add, remove, setEnabled } = useStremioAddons(true);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = useConfirmStore((s) => s.ask);
  const showToast = useUiStore((s) => s.showToast);

  const submit = async () => {
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const preview = await previewStremioAddon(url.trim());
      const confirmed = await ask({
        icon: Puzzle,
        title: getString("stremio_add_title"),
        message: preview.description || getString("stremio_add_body"),
        item: { title: preview.name, subtitle: joinIsolated([getString("media_sources_version", preview.version), preview.host]), image: preview.logo },
        confirmLabel: getString("media_sources_add"),
      });
      if (!confirmed) return;
      await add(url.trim());
      setUrl("");
      showToast({ variant: "success", message: getString("stremio_added", preview.name) });
    } catch (caught) {
      setError(addonError(caught));
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async (addon: AddedStremioAddon) => {
    const confirmed = await ask({
      title: getString("stremio_remove_title"),
      message: getString("stremio_remove_body"),
      item: { title: addon.name, subtitle: addon.host, image: addon.logo },
      confirmLabel: getString("media_sources_remove"),
      destructive: true,
    });
    if (confirmed) await remove(addon.id).catch(() => showToast({ variant: "error", message: getString("media_sources_save_failed") }));
  };

  return (
    <SettingsGroup title={getString("stremio_addons")}>
      <p className="px-5 pt-4 text-xs leading-relaxed text-chrome-neutral-400">{getString("stremio_notice")}</p>
      <div className="px-5 py-4">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <TextInput
            type="url"
            value={url}
            onChange={setUrl}
            spellCheck={false}
            autoComplete="off"
            dir="ltr"
            placeholder={getString("stremio_add_placeholder")}
            aria-label={getString("stremio_add_label")}
            className="min-w-0 flex-1 focus-visible:ring-2 focus-visible:ring-primary"
          />
          <Button type="submit" disabled={busy || !url.trim()}>
            {busy ? getString("media_sources_checking") : getString("media_sources_add")}
          </Button>
        </form>
        {error ? (
          <p role="alert" className="mt-2 text-xs text-chrome-red-400">
            {error}
          </p>
        ) : null}
      </div>
      {addons && addons.length === 0 ? <p className="px-5 pb-4 text-xs text-chrome-neutral-500">{getString("stremio_empty")}</p> : null}
      {addons?.map((addon) => (
        <AddonRow
          key={addon.id}
          addon={addon}
          onToggle={(on) => void setEnabled(addon.id, on).catch(() => showToast({ variant: "error", message: getString("media_sources_save_failed") }))}
          onRemove={() => void onRemove(addon)}
        />
      ))}
    </SettingsGroup>
  );
}
