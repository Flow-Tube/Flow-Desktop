import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";

import { confirmAction } from "../../lib/dialogs";
import { getString } from "../../lib/i18n/index";
import { SB_CATEGORY_META } from "../../lib/sponsorBlockCategories";
import { useSponsorBlockCategoryStats } from "../../lib/useSponsorBlockCategoryStats";
import { DEFAULT_SB_COLORS, SPONSORBLOCK_CATEGORIES, useSettingsStore } from "../../store/useSettingsStore";
import { SponsorBlockCategoryRow } from "../extensions/SponsorBlockCategoryRow";
import { SponsorBlockStatsDashboard } from "../extensions/SponsorBlockStatsDashboard";
import { SettingsGroup } from "../settings/SettingsGroup";
import { TextInput } from "../ui/TextInput";

/** What each kind of segment does, the time saved so far, and the server the segments come from. */
export function SponsorBlockDetails() {
  const {
    loadSettings,
    sponsorBlockColors,
    setCategoryColor,
    sponsorBlockActions,
    setCategoryAction,
    savedMinutes,
    segmentsSkipped,
    resetStats,
    serverUrl,
    setServerUrl,
  } = useSettingsStore();
  const { stats } = useSponsorBlockCategoryStats(segmentsSkipped);
  const [server, setServer] = useState(serverUrl);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);
  useEffect(() => setServer(serverUrl), [serverUrl]);

  const reset = async () => {
    const confirmed = await confirmAction({
      title: getString("extensions_reset_stats_title"),
      message: getString("extensions_reset_stats_body"),
      icon: RotateCcw,
      confirmLabel: getString("reset"),
      destructive: true,
    });
    if (confirmed) void resetStats();
  };

  return (
    <>
      <SettingsGroup title={getString("extensions_segment_categories")}>
        {SPONSORBLOCK_CATEGORIES.map((category) => (
          <SponsorBlockCategoryRow
            key={category}
            name={SB_CATEGORY_META[category].name}
            description={SB_CATEGORY_META[category].description}
            isHighlight={category === "poi_highlight"}
            color={sponsorBlockColors[category] ?? DEFAULT_SB_COLORS[category]}
            action={sponsorBlockActions[category] ?? "skip"}
            defaultColor={DEFAULT_SB_COLORS[category]}
            onColorChange={(color) => void setCategoryColor(category, color)}
            onActionChange={(action) => void setCategoryAction(category, action)}
          />
        ))}
      </SettingsGroup>
      <SettingsGroup title={getString("extensions_server_section")}>
        <div className="space-y-2 px-5 py-4">
          <div className="text-sm font-medium text-chrome-neutral-200">{getString("extensions_api_server")}</div>
          <p className="text-xs text-chrome-neutral-400">{getString("extensions_api_server_description")}</p>
          <TextInput
            value={server}
            onChange={setServer}
            onBlur={() => void setServerUrl(server)}
            placeholder="https://sponsor.ajay.app"
            className="w-full"
            inputMode="url"
          />
        </div>
      </SettingsGroup>
      <SponsorBlockStatsDashboard
        savedMinutes={savedMinutes}
        segmentsSkipped={segmentsSkipped}
        categoryStats={stats}
        colors={sponsorBlockColors}
        onReset={() => void reset()}
      />
    </>
  );
}
