import { useEffect, useState } from "react";
import { Share } from "lucide-react";

import { getAppMetadata } from "../../lib/appMetadata";
import { getString } from "../../lib/i18n/index";
import { readDeviceInfo, shareTextFile, type DeviceInfo } from "../../lib/iosDevice";
import { useNativeCodecSupport } from "../../lib/nativeCodecs";
import { CODEC_NAMES } from "../../lib/nativeQualityMenu";
import type { VideoCodecFamily } from "../../lib/codecHealth";
import { useUiStore } from "../../store/useUiStore";
import { SettingsGroup } from "../settings/SettingsGroup";
import { SettingItem } from "../settings/SettingItem";

/** This phone, its system and the codecs it decodes. */
function useDeviceSummary() {
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const support = useNativeCodecSupport();
  useEffect(() => {
    let current = true;
    void readDeviceInfo().then((info) => current && setDevice(info), () => {});
    void getAppMetadata().then((app) => current && setVersion(app.version), () => {});
    return () => {
      current = false;
    };
  }, []);
  const codecs = (Object.keys(CODEC_NAMES) as VideoCodecFamily[]).filter((family) => support[family]);
  return {
    model: device?.model ?? null,
    system: device?.system ?? null,
    version,
    codecs: codecs.map((family) => CODEC_NAMES[family]).join(", "),
  };
}

export function DeviceInfoCard() {
  const { model, system, version, codecs } = useDeviceSummary();
  const unknown = getString("settings_unknown");
  const rows = [
    ["ios_device_model", model],
    ["ios_device_system", system],
    ["settings_version", version],
    ["ios_device_codecs", codecs],
  ] as const;
  return (
    <SettingsGroup title={getString("ios_device_info")}>
      {rows.map(([title, value]) => (
        <SettingItem key={title} title={getString(title)}>
          <span className="select-text text-sm text-chrome-neutral-400">{value ?? unknown}</span>
        </SettingItem>
      ))}
    </SettingsGroup>
  );
}

/** Hands the logs, headed by what they came from, to the system's share sheet. */
export function ShareReportRow({ logs }: { logs: string }) {
  const { model, system, version, codecs } = useDeviceSummary();
  const showToast = useUiStore((state) => state.showToast);
  const share = () => {
    const head = [`Flow ${version ?? "?"}`, system ?? "?", model ?? "?", `Codecs: ${codecs}`].join("\n");
    const name = `flow_report_${new Date().toISOString().slice(0, 10)}.txt`;
    shareTextFile(name, `${head}\n\n${logs}`).catch((error) => {
      console.warn("Failed to share the report", error);
      showToast({ variant: "error", message: getString("ios_share_report_failed") });
    });
  };
  return (
    <SettingsGroup>
      <SettingItem
        title={getString("ios_share_report")}
        description={getString("ios_share_report_summary")}
        icon={<Share className="h-5 w-5" />}
        disabled={!logs.trim()}
        onSelect={share}
      />
    </SettingsGroup>
  );
}
