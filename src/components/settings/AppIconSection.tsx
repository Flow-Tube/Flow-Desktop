import { useRef, type KeyboardEvent } from "react";
import { APP_ICONS, appIconPreview, readAppIcon, type AppIconId } from "../../lib/appIcons";
import { getString } from "../../lib/i18n/index";
import { IS_LINUX_RUNTIME, IS_MACOS_RUNTIME } from "../../lib/platform";
import { SETTINGS } from "../../lib/settings/schema";
import { useIsNightlyBuild } from "../../lib/useIsNightlyBuild";
import { setSettingValue, useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useUiStore } from "../../store/useUiStore";

const whereItShows = IS_MACOS_RUNTIME ? "settings_app_icon_where_macos" : IS_LINUX_RUNTIME ? "settings_app_icon_where_linux" : "settings_app_icon_where_windows";

/** Settings > Appearance: Flow for Android's launcher icons for the Dock or taskbar (#802). */
export function AppIconSection() {
  const chosen = useAppSettingsStore((state) => readAppIcon(state.values[SETTINGS.APP_ICON]));
  const nightly = useIsNightlyBuild();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const choose = async (id: AppIconId) => {
    if (id === chosen) return;
    const saved = await setSettingValue(SETTINGS.APP_ICON, id);
    if (!saved) useUiStore.getState().showToast({ variant: "error", message: getString("settings_app_icon_failed") });
  };

  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + APP_ICONS.length) % APP_ICONS.length;
    const icon = APP_ICONS[next];
    if (icon) void choose(icon.id);
    buttons.current[next]?.focus();
  };

  return (
    <section className="mt-8 rounded-2xl surface-panel p-5" data-setting-title={getString("settings_app_icon")}>
      <h2 id="settings-app-icon" className="text-base font-medium text-chrome-neutral-200">
        {getString("settings_app_icon")}
      </h2>
      <p className="mt-1 text-sm text-chrome-neutral-400">{getString(whereItShows)}</p>
      <div role="radiogroup" aria-labelledby="settings-app-icon" className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
        {APP_ICONS.map((icon, index) => {
          const selected = icon.id === chosen;
          const name = getString(icon.name);
          return (
            <button
              key={icon.id}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => void choose(icon.id)}
              onKeyDown={(event) => move(event, index)}
              className={`flex flex-col items-center gap-2 rounded-xl border-2 p-3 transition-colors duration-200 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chrome-neutral-300 ${
                selected ? "border-primary bg-surface-container-high" : "border-transparent hover:bg-surface-container"
              }`}
            >
              <img src={appIconPreview(icon.id, nightly)} alt="" draggable={false} className="h-14 w-14" />
              <span className="line-clamp-2 text-center text-xs text-chrome-neutral-300">{name}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
