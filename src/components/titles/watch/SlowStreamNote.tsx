import { getString } from "../../../lib/i18n/index";

/** Under a stream's details when its estimated bitrate is more than the connection carries. */
export function SlowStreamNote({ show }: { show: boolean }) {
  if (!show) return null;
  return <span className="block truncate text-xs text-chrome-amber-400">{getString("titles_sources_may_be_slow")}</span>;
}
