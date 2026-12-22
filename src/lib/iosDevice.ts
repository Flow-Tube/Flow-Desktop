import { invoke } from "@tauri-apps/api/core";

import { isNativeGlassEnabled } from "./nativeGlass";

/** What Settings asks of the phone itself (src-tauri/src/ios_device.rs). Everything is a no-op off iOS. */

export interface PrivacySpec {
  lock: boolean;
  graceSeconds: number;
  hideInSwitcher: boolean;
  /** Shown on the lock itself, which is up before the page has loaded. */
  title: string;
  unlock: string;
  reason: string;
}

const send = (command: string, args?: Record<string, unknown>) => {
  if (!isNativeGlassEnabled()) return;
  void invoke(command, args).catch((error) => console.warn(`${command} failed`, error));
};

export const configurePrivacy = (spec: PrivacySpec) => send("ios_privacy_configure", { spec });

export type OwnerAnswer = "owner" | "refused" | "unavailable" | "failed";

/** Asks for Face ID, Touch ID or the passcode; "unavailable" when this phone has no passcode. */
export async function authenticateOwner(reason: string): Promise<OwnerAnswer> {
  try {
    return await invoke<OwnerAnswer>("ios_privacy_authenticate", { reason });
  } catch {
    return "failed";
  }
}

export const setHapticsEnabled = (enabled: boolean) => send("ios_set_haptics", { enabled });

/** A light tick under the finger, unless vibration is off in Settings. */
export const hapticTick = () => send("ios_haptic", { kind: 0 });

export const openNotificationSettings = () => send("ios_open_notification_settings");

export interface BedtimeReminder {
  hour: number;
  minute: number;
  title: string;
  body: string;
}

/** Schedules the daily bedtime reminder, which then comes with Flow closed too; null takes it back. */
export const scheduleBedtime = (spec: BedtimeReminder | null) => send("ios_schedule_bedtime", { spec });

/** Offers `text` as a file in the system's share sheet. */
export const shareTextFile = (name: string, text: string): Promise<void> => invoke("ios_share_text", { name, text });

export interface DeviceInfo {
  model: string;
  system: string;
}

export const readDeviceInfo = (): Promise<DeviceInfo> => invoke("ios_device_info");

export type AppIconResult = "ok" | "unsupported" | "failed";

/** Switches the iOS home-screen icon via `UIApplication.setAlternateIconName`. */
export async function setNativeAppIcon(icon: string): Promise<AppIconResult> {
  if (!isNativeGlassEnabled()) return "ok";
  try {
    return await invoke<AppIconResult>("ios_set_app_icon", { icon });
  } catch {
    return "failed";
  }
}

export async function getNativeAppIcon(): Promise<string | null> {
  if (!isNativeGlassEnabled()) return null;
  try {
    return await invoke<string>("ios_get_app_icon");
  } catch {
    return null;
  }
}
