import type { KeychainProblem } from "./api/linked";
import type { StringKey } from "./i18n/index";
import { IS_LINUX_RUNTIME, IS_MACOS_RUNTIME } from "./platform";

export type KeychainPlatform = "macos" | "linux" | "flatpak" | "windows";

export const KEYCHAIN_PLATFORM: KeychainPlatform = IS_MACOS_RUNTIME ? "macos" : IS_LINUX_RUNTIME ? "linux" : "windows";

/** The platform to word the advice for: a Flatpak reaches its keychain through the Secret portal. */
export const keychainPlatform = (sandboxed = false): KeychainPlatform => (sandboxed ? "flatpak" : KEYCHAIN_PLATFORM);

const UNAVAILABLE: Record<KeychainPlatform, StringKey> = {
  macos: "linked_keychain_unavailable",
  windows: "linked_keychain_unavailable",
  linux: "linked_keychain_unavailable_linux",
  flatpak: "linked_keychain_unavailable_flatpak",
};

const LOCKED: Record<KeychainPlatform, StringKey> = {
  macos: "linked_keychain_macos",
  windows: "linked_keychain_locked",
  linux: "linked_keychain_locked_linux",
  flatpak: "linked_keychain_locked_flatpak",
};

/** The title and advice for a keychain that hasn't given Sync this device's keys, in each system's words. */
export function keychainCopy(
  problem: KeychainProblem,
  platform: KeychainPlatform = KEYCHAIN_PLATFORM,
): { title: StringKey; body: StringKey } {
  if (problem === "keysMissing") return { title: "linked_keys_missing_title", body: "linked_keys_missing_body" };
  if (problem === "unavailable") {
    return { title: "linked_keychain_title_missing", body: UNAVAILABLE[platform] };
  }
  const title = "linked_keychain_title";
  if (problem === "failed") return { title, body: "linked_keychain_failed" };
  if (platform === "macos") return { title, body: "linked_keychain_macos" };
  if (problem === "waiting") return { title, body: "linked_keychain_waiting" };
  return { title, body: LOCKED[platform] };
}
