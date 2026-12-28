import { useEffect } from "react";
import { Download, ExternalLink, RefreshCw, Sparkles } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { triggerIosUpdateAction, useIosUpdateStore } from "../../lib/iosUpdates";
import { SETTINGS } from "../../lib/settings/schema";
import { useBoolPref } from "../../lib/usePreference";
import { useUiStore } from "../../store/useUiStore";
import { SettingsGroup } from "../settings/SettingsGroup";
import { Button } from "../ui/Button";
import { ToggleSwitch } from "../ui/ToggleSwitch";

export function IosUpdatesCard() {
  const status = useIosUpdateStore((s) => s.status);
  const info = useIosUpdateStore((s) => s.info);
  const check = useIosUpdateStore((s) => s.check);
  const [autoCheck, setAutoCheck] = useBoolPref(SETTINGS.IOS_AUTO_UPDATE_CHECK);
  const showToast = useUiStore((s) => s.showToast);

  useEffect(() => {
    if (status === "idle") void check({ force: false });
  }, [status, check]);

  const checking = status === "checking";
  const canOta = Boolean(info?.updateAvailable && info.hasDeveloperAccount && info.otaInstallUrl);
  const isTestFlight = info?.distribution === "testflight";

  const handleManualCheck = async () => {
    const result = await check({ force: true, notify: false, autoInstall: false });
    if (!result) {
      showToast({ variant: "error", message: getString("updater_check_failed") });
    } else if (result.updateAvailable) {
      showToast({ variant: "info", message: getString("ios_update_available_body", result.latestVersion) });
    } else {
      showToast({ variant: "success", message: getString("updater_up_to_date") });
    }
  };

  return (
    <SettingsGroup title={getString("settings_group_updates")}>
      <div className="flex items-center justify-between gap-3 px-5 py-4" data-setting-title={getString("ios_update_latest_version")}>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-chrome-neutral-200">{getString("ios_update_latest_version")}</div>
          <div className="mt-0.5 text-xs text-chrome-neutral-400">
            {checking && !info
              ? getString("settings_checking")
              : info
                ? info.updateAvailable
                  ? getString("ios_update_available_title")
                  : getString("updater_up_to_date")
                : status === "error"
                  ? getString("updater_check_failed")
                  : getString("settings_unknown")}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {info ? (
            <>
              <span className="select-text text-sm font-medium text-chrome-neutral-200" dir="ltr">
                {info.latestVersion}
              </span>
              {info.updateAvailable && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/20 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  <Sparkles size={12} aria-hidden="true" />
                  {getString("ios_update_badge_new")}
                </span>
              )}
            </>
          ) : (
            <span className="text-sm text-chrome-neutral-400">
              {checking ? getString("settings_checking") : getString("settings_unknown")}
            </span>
          )}
        </div>
      </div>

      {(info?.updateAvailable || isTestFlight) && info && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-chrome-neutral-200">
              {canOta
                ? getString("ios_update_install")
                : isTestFlight
                  ? getString("ios_update_testflight_title")
                  : getString("ios_update_download_github")}
            </div>
            <div className="mt-0.5 text-xs leading-relaxed text-chrome-neutral-400">
              {canOta
                ? getString("ios_update_ota_summary")
                : isTestFlight
                  ? getString("ios_update_testflight_summary")
                  : getString("ios_update_free_notice")}
            </div>
          </div>
          <Button variant={canOta || info.updateAvailable ? "primary" : "secondary"} size="sm" onClick={() => void triggerIosUpdateAction(info)}>
            {canOta ? <Download size={14} /> : <ExternalLink size={14} />}
            {canOta
              ? getString("ios_update_install")
              : isTestFlight
                ? getString("ios_update_open_testflight")
                : getString("ios_update_open_release")}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-chrome-neutral-200">{getString("settings_check_for_updates")}</div>
          <div className="mt-0.5 text-xs text-chrome-neutral-400">
            {getString("settings_check_for_updates_desc", info?.currentTag?.replace(/^v/, "") ?? info?.currentVersion ?? getString("settings_unknown"))}
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void handleManualCheck()} disabled={checking}>
          <RefreshCw size={14} className={checking ? "animate-spin" : undefined} />
          {checking ? getString("settings_checking") : getString("settings_check_for_updates")}
        </Button>
      </div>

      <div className="flex items-center justify-between gap-3 px-5 py-4" data-setting-title={getString("ios_auto_update_check")}>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-chrome-neutral-200">{getString("ios_auto_update_check")}</div>
          <div className="mt-0.5 text-xs text-chrome-neutral-400">{getString("ios_auto_update_check_summary")}</div>
        </div>
        <ToggleSwitch checked={autoCheck} onChange={setAutoCheck} />
      </div>
    </SettingsGroup>
  );
}
