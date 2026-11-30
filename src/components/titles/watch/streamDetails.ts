import { getString } from "../../../lib/i18n/index";

export function sizeLabel(bytes: number | null): string | null {
  if (!bytes) return null;
  return bytes >= 1e9 ? getString("titles_size_gb", (bytes / 1e9).toFixed(1)) : getString("titles_size_mb", Math.round(bytes / 1e6));
}
