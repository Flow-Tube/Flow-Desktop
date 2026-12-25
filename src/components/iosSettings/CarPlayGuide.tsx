import type { ReactNode } from "react";
import { AudioLines, LayoutGrid, ListVideo, type LucideIcon } from "lucide-react";

import { getString, type StringKey } from "../../lib/i18n/index";
import { useCarPlayStatus, type CarPlayStatus } from "../../lib/useCarPlayStatus";
import { SettingItem } from "../settings/SettingItem";
import { SettingsGroup } from "../settings/SettingsGroup";

const STEPS: StringKey[] = ["ios_carplay_step_settings", "ios_carplay_step_add", "ios_carplay_step_swipe"];

const WIDGETS: Array<{ title: StringKey; summary: StringKey; icon: LucideIcon }> = [
  { title: "ios_carplay_widget_playback", summary: "ios_carplay_widget_playback_summary", icon: AudioLines },
  { title: "ios_carplay_widget_quick", summary: "ios_carplay_widget_quick_summary", icon: LayoutGrid },
  { title: "ios_carplay_widget_videos", summary: "ios_carplay_widget_videos_summary", icon: ListVideo },
];

const PHRASES: StringKey[] = ["ios_carplay_siri_channel", "ios_carplay_siri_resume", "ios_carplay_siri_mix"];

/** What keeps the widgets of this installation from working, if anything does. */
function widgetProblem(status: CarPlayStatus): StringKey | null {
  if (!status.hasWidgets) return "ios_carplay_widgets_missing";
  return status.sharesWithWidgets ? null : "ios_carplay_widgets_unshared";
}

function TextRow({ lead, children }: { lead?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3.5 px-5 py-3.5 text-sm leading-relaxed text-chrome-neutral-200">
      {lead}
      <p className="min-w-0 flex-1">{children}</p>
    </div>
  );
}

/** Whether the car is connected, how Flow's widgets get onto its screen, and what Siri understands. */
export function CarPlayGuide() {
  const status = useCarPlayStatus();
  const problem = status && widgetProblem(status);
  return (
    <>
      <SettingsGroup title={getString("ios_carplay_status")}>
        <SettingItem title={getString("ios_carplay_connection")}>
          <span className="text-sm text-chrome-neutral-400">
            {status && getString(status.connected ? "ios_carplay_connected" : "ios_carplay_not_connected")}
          </span>
        </SettingItem>
        <SettingItem title={getString("ios_carplay_widgets")} description={problem ? getString(problem) : undefined}>
          <span className={`text-sm ${problem ? "text-primary" : "text-chrome-neutral-400"}`}>
            {status && getString(problem ? "ios_carplay_widgets_problem" : "ios_carplay_widgets_ready")}
          </span>
        </SettingItem>
      </SettingsGroup>

      <section className="space-y-2">
        <SettingsGroup title={getString("ios_carplay_setup")}>
          {STEPS.map((step, index) => (
            <TextRow
              key={step}
              lead={
                <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/20 text-xs font-bold text-primary">
                  {index + 1}
                </span>
              }
            >
              {getString(step)}
            </TextRow>
          ))}
        </SettingsGroup>
        <p className="px-3 text-xs leading-relaxed text-chrome-neutral-400">{getString("ios_carplay_setup_footer")}</p>
      </section>

      <SettingsGroup title={getString("ios_carplay_widgets")}>
        {WIDGETS.map(({ title, summary, icon: Icon }) => (
          <SettingItem key={title} title={getString(title)} description={getString(summary)} icon={<Icon size={20} />}>
            {null}
          </SettingItem>
        ))}
      </SettingsGroup>

      <SettingsGroup title={getString("ios_carplay_siri")}>
        {PHRASES.map((phrase) => (
          <TextRow key={phrase}>{getString(phrase)}</TextRow>
        ))}
      </SettingsGroup>
    </>
  );
}
