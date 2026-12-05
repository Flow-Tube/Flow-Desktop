import { useEffect } from "react";
import { takeProfileResetOutcome } from "../api/profiles";
import { IS_MAIN_WINDOW } from "../appWindow";
import { getString } from "../i18n/index";
import { useUiStore } from "../../store/useUiStore";

/** On the first start after a reset, the main window says how it went. */
export function useProfileResetNotice(): void {
  const showToast = useUiStore((state) => state.showToast);
  useEffect(() => {
    if (!IS_MAIN_WINDOW) return;
    takeProfileResetOutcome()
      .then((outcome) => {
        if (outcome === "done") showToast({ message: getString("profile_reset_done"), variant: "success" });
        if (outcome === "failed") showToast({ message: getString("profile_reset_wipe_failed"), variant: "error" });
      })
      .catch(() => undefined);
  }, [showToast]);
}
