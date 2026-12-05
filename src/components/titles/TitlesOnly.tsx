import { Navigate, Outlet } from "react-router-dom";

import { useTitlesEnabled } from "../../lib/titles/useTitlesEnabled";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";

/** Movies & TV pages, which lead Home while the setting is off: a saved link or an old tab can still point here. */
export function TitlesOnly() {
  const loaded = useAppSettingsStore((state) => state.loaded);
  const enabled = useTitlesEnabled();
  // Off by default, so the decision waits for the saved settings; a restored tab would bounce otherwise.
  if (!loaded) return null;
  return enabled ? <Outlet /> : <Navigate to="/" replace />;
}
