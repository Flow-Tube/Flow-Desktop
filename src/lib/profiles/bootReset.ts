import { activeProfile, clearActiveProfileKeys, clearAllKeys, profileStorage } from "../storage/profileStorage";

// Imported first in main.tsx and importing nothing that reads storage, so it runs before any
// store or module loads a value the reset is meant to remove.

const RESET_DONE_KEY = "flow_reset_done";

/**
 * Clears the web storage of a profile reset in this start. Every window gets the token, so the
 * first one clears and records it and the rest leave the storage alone.
 */
export function clearResetProfileStorage(): boolean {
  const { resetToken: token, resetScope } = activeProfile();
  if (!token || profileStorage.getItem(RESET_DONE_KEY, "device") === token) return false;
  if (resetScope === "app") clearAllKeys();
  else clearActiveProfileKeys();
  profileStorage.setItem(RESET_DONE_KEY, token, "device");
  return true;
}

if (typeof window !== "undefined") {
  try {
    clearResetProfileStorage();
  } catch {
    // Storage that can't be read has nothing to clear; the app starts either way.
  }
}
