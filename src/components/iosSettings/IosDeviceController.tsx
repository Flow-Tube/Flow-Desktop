import { useEffect } from "react";

import { watchDownloadNetwork } from "../../lib/downloadPolicy";
import { getString } from "../../lib/i18n/index";
import { configurePrivacy, hapticTick, scheduleBedtime, setHapticsEnabled } from "../../lib/iosDevice";
import { SETTINGS } from "../../lib/settings/schema";
import { useBoolPref, useNumberPref, usePreference } from "../../lib/usePreference";
import { watchDailyLimit } from "../../lib/wellbeing/dailyLimit";
import { useBarColours } from "../../lib/useBarColours";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";

/** Rows of a list keep their own width unless the person picked another; see `--flow-row-thumb` in ios-settings.py. */
const ROW_THUMBNAIL: Record<string, string> = { compact: "7.5rem", large: "12.5rem" };

const TICKING_CONTROLS = '[role="switch"], [role="option"], [role="radio"]';

/** Keeps the phone in step with the settings that act outside the page. Mounted once, in the main window. */
export function IosDeviceController() {
  const loaded = useAppSettingsStore((state) => state.loaded);
  const [locked] = useBoolPref(SETTINGS.APP_LOCK);
  const [graceSeconds] = useNumberPref(SETTINGS.APP_LOCK_GRACE_SECONDS);
  const [hideInSwitcher] = useBoolPref(SETTINGS.HIDE_IN_APP_SWITCHER);
  const [haptics] = useBoolPref(SETTINGS.HAPTICS);
  const [reminders] = useBoolPref(SETTINGS.SCREEN_TIME_REMINDERS);
  const [bedtimeOn] = useBoolPref(SETTINGS.BEDTIME_REMINDER);
  const [bedtime] = usePreference(SETTINGS.BEDTIME_START);
  const [limited] = useBoolPref(SETTINGS.DAILY_LIMIT);
  const [limitMinutes] = useNumberPref(SETTINGS.DAILY_LIMIT_MINUTES);
  const [thumbnailSize] = usePreference(SETTINGS.THUMBNAIL_SIZE);
  const [loadingAnimation] = usePreference(SETTINGS.LOADING_ANIMATION);

  useEffect(() => {
    // Before the settings are read they all look off, which would open a locked app.
    if (!loaded) return;
    configurePrivacy({
      lock: locked,
      graceSeconds,
      hideInSwitcher,
      title: getString("ios_app_lock_screen"),
      unlock: getString("ios_app_lock_unlock"),
      reason: getString("ios_app_lock_reason"),
    });
  }, [loaded, locked, graceSeconds, hideInSwitcher]);

  useEffect(() => {
    if (!loaded) return;
    setHapticsEnabled(haptics);
    if (!haptics) return;
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(TICKING_CONTROLS)) hapticTick();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [loaded, haptics]);

  useEffect(() => {
    if (!loaded) return;
    const [hour, minute] = bedtime.split(":").map(Number);
    const wanted = bedtimeOn && reminders && Number.isFinite(hour) && Number.isFinite(minute);
    scheduleBedtime(
      wanted
        ? { hour: hour!, minute: minute!, title: getString("reminder_bedtime_title"), body: getString("reminder_bedtime_body") }
        : null,
    );
  }, [loaded, bedtimeOn, reminders, bedtime]);

  useBarColours();
  useEffect(() => (limited ? watchDailyLimit(limitMinutes) : undefined), [limited, limitMinutes]);
  useEffect(watchDownloadNetwork, []);

  useEffect(() => {
    const width = ROW_THUMBNAIL[thumbnailSize];
    if (width) document.documentElement.style.setProperty("--flow-row-thumb", width);
    else document.documentElement.style.removeProperty("--flow-row-thumb");
  }, [thumbnailSize]);

  useEffect(() => {
    if (loadingAnimation && loadingAnimation !== "spinner") {
      document.documentElement.dataset.loadingStyle = loadingAnimation;
    } else {
      delete document.documentElement.dataset.loadingStyle;
    }
  }, [loadingAnimation]);

  // Warm the lazy Settings chunk after launch so the very first tap on Settings slides in without a Suspense gap.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import("../../pages/Settings").catch(() => {});
    }, 2000);
    return () => window.clearTimeout(timer);
  }, []);

  return null;
}
