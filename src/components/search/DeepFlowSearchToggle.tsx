import { EyeOff } from "lucide-react";

import { setDeepFlowEnabled } from "../../lib/deepFlow";
import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { useBoolPref } from "../../lib/usePreference";
import { ToggleSwitch } from "../ui/ToggleSwitch";

/** A Deep Flow switch above the recent searches, for a search that should leave no trace. */
export function DeepFlowSearchToggle() {
  const [shown] = useBoolPref(SETTINGS.DEEP_FLOW_ON_SEARCH);
  const [active] = useBoolPref(SETTINGS.DEEP_FLOW_ACTIVE);
  if (!shown) return null;
  return (
    <div className="mb-2 flex items-center gap-3 rounded-2xl bg-surface-container-high px-4 py-2.5">
      <EyeOff className="h-5 w-5 shrink-0 text-chrome-neutral-400" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-sm font-medium text-chrome-neutral-100">{getString("deep_flow_mode_title")}</span>
      <ToggleSwitch checked={active} onChange={(on) => void setDeepFlowEnabled(on)} />
    </div>
  );
}
