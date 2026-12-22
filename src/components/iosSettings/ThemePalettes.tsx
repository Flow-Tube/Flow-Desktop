import { useRef, useState, type ChangeEvent } from "react";
import { Download, Plus, Upload } from "lucide-react";

import { confirmAction } from "../../lib/dialogs";
import { getString, type StringKey } from "../../lib/i18n/index";
import {
  BUILTIN_THEMES,
  MAX_CUSTOM_THEMES,
  THEME_VARIANTS,
  createCustomTheme,
  type CustomThemeDefinition,
} from "../../lib/themes";
import { useTheme } from "../../lib/useTheme";
import { useThemeTransfer } from "../../lib/useThemeTransfer";
import { SettingsGroup } from "../settings/SettingsGroup";
import { CustomThemeEditor } from "../theme/CustomThemeEditor";
import { ThemePreview } from "../theme/ThemePreview";
import { Button } from "../ui/Button";

/** The light or dark variant, Flow's palettes, and the person's own themes. */
export function ThemePalettes() {
  const { themeId, variant, customThemes, followSystem, setTheme, setVariant, saveCustomThemes } = useTheme();
  const { exportThemes, importThemes } = useThemeTransfer();
  const [editing, setEditing] = useState<CustomThemeDefinition | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const full = customThemes.length >= MAX_CUSTOM_THEMES;
  const labels = {
    selectLabel: getString("theme_select"),
    editLabel: getString("theme_edit"),
    deleteLabel: getString("theme_delete"),
  };

  const importFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void importThemes(file);
  };

  const save = async (theme: CustomThemeDefinition) => {
    const known = customThemes.some((item) => item.id === theme.id);
    const next = known ? customThemes.map((item) => (item.id === theme.id ? theme : item)) : [...customThemes, theme];
    if (!(await saveCustomThemes(next))) return;
    await setTheme(theme.id);
    setEditing(null);
  };

  const remove = async (theme: CustomThemeDefinition) => {
    const confirmed = await confirmAction({
      title: getString("settings_custom_theme_delete_title", theme.name),
      message: getString("settings_custom_theme_delete_body"),
      confirmLabel: getString("delete"),
      destructive: true,
    });
    if (!confirmed) return;
    const saved = await saveCustomThemes(customThemes.filter((item) => item.id !== theme.id));
    if (saved && themeId === theme.id) await setTheme("default");
  };

  return (
    <>
      {!followSystem && (
        <SettingsGroup title={getString("theme_variant")}>
          <div className="flex flex-wrap gap-2 px-5 py-4" data-setting-title={getString("theme_variant")}>
            {THEME_VARIANTS.map((item) => (
              <Button key={item} variant={variant === item ? "primary" : "secondary"} onClick={() => void setVariant(item)}>
                {getString(`theme_variant_${item}` as StringKey)}
              </Button>
            ))}
          </div>
        </SettingsGroup>
      )}
      <section className="space-y-2" data-setting-title={getString("theme_presets")}>
        <h3 className="px-3 text-[13px] font-semibold text-primary">{getString("theme_presets")}</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {BUILTIN_THEMES.map((theme) => (
            <ThemePreview
              key={theme.id}
              name={theme.name}
              description={getString(theme.descriptionKey)}
              colors={theme.variants[variant]}
              selected={themeId === theme.id}
              onSelect={() => void setTheme(theme.id)}
              {...labels}
            />
          ))}
        </div>
      </section>
      <section className="space-y-2" data-setting-title={getString("theme_custom")}>
        <h3 className="px-3 text-[13px] font-semibold text-primary">{getString("theme_custom")}</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {customThemes.map((theme) => (
            <ThemePreview
              key={theme.id}
              name={theme.name}
              description={getString("theme_custom_card_description")}
              colors={theme.variants[variant]}
              selected={themeId === theme.id}
              custom
              onSelect={() => void setTheme(theme.id)}
              onEdit={() => setEditing(theme)}
              onDelete={() => void remove(theme)}
              {...labels}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button onClick={() => setEditing(createCustomTheme(`custom-${crypto.randomUUID()}`, getString("theme_new_name")))} disabled={full}>
            <Plus size={17} />
            {getString("theme_create")}
          </Button>
          <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={full}>
            <Upload size={17} />
            {getString("theme_import")}
          </Button>
          <Button variant="secondary" onClick={() => void exportThemes(customThemes)} disabled={customThemes.length === 0}>
            <Download size={17} />
            {getString("theme_export_all")}
          </Button>
          <input ref={fileInput} type="file" accept=".json,application/json" onChange={importFile} className="hidden" />
        </div>
      </section>
      {editing && (
        <CustomThemeEditor
          theme={editing}
          onCancel={() => setEditing(null)}
          onSave={(theme) => void save(theme)}
          onExport={(theme) => void exportThemes([theme])}
        />
      )}
    </>
  );
}
