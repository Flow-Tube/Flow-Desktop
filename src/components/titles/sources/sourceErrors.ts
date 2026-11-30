import type { StringKey } from "../../../lib/i18n/index";

/** What to tell the user when adding or checking a source list fails, by error kind. */
export function sourceListError(kind: string): StringKey {
  switch (kind) {
    case "extensionRepoUntrusted":
      return "media_sources_error_untrusted";
    case "extensionIncompatible":
      return "media_sources_error_incompatible";
    case "network":
      return "media_sources_error_network";
    case "validation":
      return "media_sources_error_address";
    default:
      return "media_sources_error_generic";
  }
}
