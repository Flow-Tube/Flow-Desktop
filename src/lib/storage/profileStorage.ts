// Web storage is one store per install, shared by every profile. Personal keys go through
// here so each profile sees only its own: Default keeps today's bare keys, other profiles use
// a "p:<id>:" prefix. The backend injects the active profile before any script runs.

export type StorageScope = "profile" | "device";

/**
 * Every key kept for the whole install rather than for one profile. Device keys are bare in
 * every profile, so a reset of Default can only tell them from its own keys by this list; the
 * "device" scope takes no other key.
 */
export const DEVICE_STORAGE_KEYS = [
  "dash_measured_speed_kbps",
  "video_decode_failures",
  "flow_graphics_notice_seen",
  "flow_animated_artwork_v2",
  "flow_animated_artwork",
  "flow.titles.bandwidthBps",
  "flow_switching_to",
  "flow_app_language",
  "flow_reset_done",
] as const;
export type DeviceStorageKey = (typeof DEVICE_STORAGE_KEYS)[number];

interface ActiveProfileInfo {
  id: string;
  isDefault: boolean;
  /** Set on the first start after this profile was reset. */
  resetToken?: string;
  /** "app" when the reset covered the whole install, with only Default left. */
  resetScope?: "profile" | "app";
}

interface ScopedStorage {
  getItem(key: string, scope?: "profile"): string | null;
  getItem(key: DeviceStorageKey, scope: "device"): string | null;
  setItem(key: string, value: string, scope?: "profile"): void;
  setItem(key: DeviceStorageKey, value: string, scope: "device"): void;
  removeItem(key: string, scope?: "profile"): void;
  removeItem(key: DeviceStorageKey, scope: "device"): void;
  keys(): string[];
}

declare global {
  interface Window {
    __FLOW_PROFILE__?: ActiveProfileInfo;
  }
}

export function activeProfile(): ActiveProfileInfo {
  const injected = typeof window === "undefined" ? undefined : window.__FLOW_PROFILE__;
  return injected?.id ? injected : { id: "", isDefault: true };
}

export function profilePrefix(profileId: string): string {
  return `p:${profileId}:`;
}

export function storageKey(key: string, scope: StorageScope = "profile"): string {
  const profile = activeProfile();
  return scope === "device" || profile.isDefault ? key : profilePrefix(profile.id) + key;
}

// Same throwing behaviour as localStorage, so callers keep their own error handling.
export const profileStorage: ScopedStorage = {
  getItem(key: string, scope?: StorageScope): string | null {
    return window.localStorage.getItem(storageKey(key, scope));
  },
  setItem(key: string, value: string, scope?: StorageScope): void {
    window.localStorage.setItem(storageKey(key, scope), value);
  },
  removeItem(key: string, scope?: StorageScope): void {
    window.localStorage.removeItem(storageKey(key, scope));
  },
  /** This profile's keys, without the prefix. */
  keys(): string[] {
    const profile = activeProfile();
    const all = Object.keys(window.localStorage);
    if (!profile.isDefault) {
      const prefix = profilePrefix(profile.id);
      return all.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
    }
    return all.filter((key) => !key.startsWith("p:"));
  },
};

/** Copies some of the active profile's keys into another profile (used when creating one). */
export function copyKeysToProfile(profileId: string, keys: readonly string[]): void {
  for (const key of keys) {
    const value = profileStorage.getItem(key);
    if (value !== null) setProfileKey(profileId, key, value);
  }
}

/** Writes a key for a profile other than Default (a new one, while creating it). */
export function setProfileKey(profileId: string, key: string, value: string): void {
  window.localStorage.setItem(profilePrefix(profileId) + key, value);
}

/** Drops a deleted profile's keys. Default's bare keys are never touched here. */
export function removeProfileKeys(profileId: string): void {
  const prefix = profilePrefix(profileId);
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith(prefix)) window.localStorage.removeItem(key);
  }
}

/** Drops every key of the active profile, keeping the device keys and the other profiles'. */
export function clearActiveProfileKeys(): void {
  const profile = activeProfile();
  if (!profile.isDefault) {
    removeProfileKeys(profile.id);
    return;
  }
  const device = new Set<string>(DEVICE_STORAGE_KEYS);
  for (const key of profileStorage.keys()) {
    if (!device.has(key)) window.localStorage.removeItem(key);
  }
}

/** Drops every key, device keys included: an app reset leaves nobody to keep them for. */
export function clearAllKeys(): void {
  window.localStorage.clear();
}

// Session storage dies with the process, so a profile switch (a restart) clears it anyway.
export const sessionStore = {
  getItem(key: string): string | null {
    return window.sessionStorage.getItem(key);
  },
  setItem(key: string, value: string): void {
    window.sessionStorage.setItem(key, value);
  },
};
