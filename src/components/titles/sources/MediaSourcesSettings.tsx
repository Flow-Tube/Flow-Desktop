import { useEffect } from "react";

import { getString } from "../../../lib/i18n/index";
import { useTitlesEnabled } from "../../../lib/titles/useTitlesEnabled";
import { useMediaSourcesStore } from "../../../store/useMediaSourcesStore";
import { SettingsGroup } from "../../settings/SettingsGroup";
import { ExtensionLists } from "./ExtensionLists";
import { AddRepoRow, RepoList } from "./RepoList";
import { StremioAddons } from "./StremioAddons";
import { TitlesExtrasSettings } from "./TitlesExtrasSettings";

/** Marks the group a Movies & TV error opens the Extensions page on. */
export const MEDIA_SOURCES_GROUP = "media-sources";

/** Extensions > Movies & TV sources, shown while Movies & TV is on. */
export function MediaSourcesSettings() {
  const enabled = useTitlesEnabled();
  const load = useMediaSourcesStore((s) => s.load);

  useEffect(() => {
    if (enabled) void load().catch(() => undefined);
  }, [enabled, load]);

  if (!enabled) return null;
  return (
    <>
      <SettingsGroup title={getString("media_sources")} anchor={MEDIA_SOURCES_GROUP}>
        <p className="px-5 pt-4 text-xs leading-relaxed text-chrome-neutral-400">{getString("media_sources_notice")}</p>
        <AddRepoRow />
        <RepoList />
      </SettingsGroup>
      <ExtensionLists />
      <StremioAddons />
      <TitlesExtrasSettings />
    </>
  );
}
