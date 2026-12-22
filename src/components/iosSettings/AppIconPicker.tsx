import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check } from "lucide-react";

import { APP_ICONS, appIconPreview, readAppIcon, type AppIconId } from "../../lib/appIcons";
import { getString } from "../../lib/i18n/index";
import { getNativeAppIcon, hapticTick, setNativeAppIcon } from "../../lib/iosDevice";
import { SETTINGS } from "../../lib/settings/schema";
import { useIsNightlyBuild } from "../../lib/useIsNightlyBuild";
import { setSettingValue, useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useUiStore } from "../../store/useUiStore";

/** Settings > Appearance > App icon: switches the iOS Home Screen icon via `setAlternateIconName`. */
export function AppIconPicker() {
  const chosen = useAppSettingsStore((state) => readAppIcon(state.values[SETTINGS.APP_ICON]));
  const nightly = useIsNightlyBuild();
  const [busy, setBusy] = useState(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    let alive = true;
    const syncNative = () => {
      void getNativeAppIcon().then((active) => {
        if (!alive || !active) return;
        const valid = readAppIcon(active);
        if (valid !== useAppSettingsStore.getState().values[SETTINGS.APP_ICON]) {
          void setSettingValue(SETTINGS.APP_ICON, valid);
        }
      });
    };
    syncNative();
    const onVisible = () => {
      if (document.visibilityState === "visible") syncNative();
    };
    window.addEventListener("focus", syncNative);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.removeEventListener("focus", syncNative);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const choose = async (id: AppIconId) => {
    if (id === chosen || busy) return;
    setBusy(true);
    hapticTick();
    try {
      const result = await setNativeAppIcon(id);
      if (result !== "ok") {
        // Re-check native state in case iOS finished applying after a delayed alert dismissal.
        const actual = await getNativeAppIcon();
        if (actual && readAppIcon(actual) === id) {
          await setSettingValue(SETTINGS.APP_ICON, id);
          return;
        }
        useUiStore.getState().showToast({ variant: "error", message: getString("settings_app_icon_failed") });
        return;
      }
      const saved = await setSettingValue(SETTINGS.APP_ICON, id);
      if (!saved) {
        useUiStore.getState().showToast({ variant: "error", message: getString("settings_app_icon_failed") });
      }
    } finally {
      setBusy(false);
    }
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
    <section className="space-y-3">
      <p
        data-setting-title={getString("settings_app_icon")}
        className="px-3 text-xs leading-relaxed text-chrome-neutral-400"
      >
        {getString("ios_app_icon_where")}
      </p>
      <div
        role="radiogroup"
        aria-label={getString("settings_app_icon")}
        className="grid grid-cols-3 gap-2.5 sm:grid-cols-4"
      >
        {APP_ICONS.map((icon, index) => {
          const selected = icon.id === chosen;
          const name = icon.id === "default" ? getString("ios_app_icon_default") : getString(icon.name);
          return (
            <button
              key={icon.id}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={busy}
              tabIndex={selected ? 0 : -1}
              onClick={() => void choose(icon.id)}
              onKeyDown={(event) => move(event, index)}
              className={`relative flex flex-col items-center gap-2 rounded-2xl border-2 px-2.5 py-3 transition-colors duration-200 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chrome-neutral-300 ${
                selected ? "border-primary bg-surface-row" : "border-transparent bg-surface-row/70 active:scale-[0.98]"
              }`}
            >
              <div className="relative">
                <img
                  src={appIconPreview(icon.id, nightly)}
                  alt=""
                  draggable={false}
                  className="h-14 w-14 rounded-[22%] shadow-sm"
                />
                {selected && (
                  <span className="absolute -bottom-1 -end-1 grid h-5 w-5 place-items-center rounded-full bg-primary text-on-primary shadow">
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
              </div>
              <span className="line-clamp-2 text-center text-xs font-medium text-chrome-neutral-200">{name}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
