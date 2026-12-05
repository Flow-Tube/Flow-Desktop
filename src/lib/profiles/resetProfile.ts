import { RotateCcw } from "lucide-react";
import { normalizeBackendError } from "../api/errors";
import { resetRunningProfile } from "../api/profiles";
import { closePipWindow } from "../api/pip";
import { clearDiscordPresence } from "../api/discord";
import { saveBackupFile } from "../backup/exportFile";
import { confirmAction } from "../dialogs";
import { getString } from "../i18n/index";
import { leaveGroupFirst } from "../linked/leaveFirst";
import { useUiStore } from "../../store/useUiStore";
import { profileErrorMessage } from "./profileErrors";

/**
 * Resets the running profile and restarts Flow. Resolves false when the user keeps a linked
 * group, so nothing changes. Nothing is saved first: the next start erases it anyway.
 */
export async function resetProfile(): Promise<boolean> {
  if (!(await leaveGroupFirst())) return false;
  await closePipWindow().catch(() => undefined);
  for (const media of document.querySelectorAll<HTMLMediaElement>("video, audio")) media.pause();
  void clearDiscordPresence();
  await resetRunningProfile();
  return true;
}

async function exportBackupFirst(): Promise<void> {
  const { showToast } = useUiStore.getState();
  try {
    const result = await saveBackupFile("APP_DATA", getString("settings_export_data"));
    if (result) showToast({ message: getString("settings_export_success"), variant: "success" });
  } catch {
    showToast({ message: getString("settings_export_failed"), variant: "error" });
  }
}

function resetErrorMessage(error: unknown): string {
  const { kind, message } = normalizeBackendError(error);
  if (kind === "profileSwitchRefused" && message === "syncRunning") return getString("profile_reset_refused_sync");
  return profileErrorMessage(error, "profile_reset_failed");
}

/** Says what a reset erases and keeps, offers a backup, and resets once confirmed. */
export async function askToResetProfile(): Promise<void> {
  const confirmed = await confirmAction({
    title: getString("profile_reset_confirm_title"),
    message: getString("profile_reset_confirm_body"),
    icon: RotateCcw,
    confirmLabel: getString("profile_reset_confirm"),
    destructive: true,
    sideAction: { label: getString("profile_reset_export_first"), onSelect: () => void exportBackupFirst() },
  });
  if (!confirmed) return;
  try {
    await resetProfile();
  } catch (error) {
    useUiStore.getState().showToast({ message: resetErrorMessage(error), variant: "error" });
  }
}
