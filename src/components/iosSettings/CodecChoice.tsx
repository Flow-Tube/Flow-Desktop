import { useEffect, useState } from "react";
import { Check } from "lucide-react";

import { isCodecFailingOnDevice, type VideoCodecFamily } from "../../lib/codecHealth";
import { getString, type StringKey } from "../../lib/i18n/index";
import { readDeviceInfo } from "../../lib/iosDevice";
import { useNativeCodecSupport } from "../../lib/nativeCodecs";
import { SETTINGS } from "../../lib/settings/schema";
import { usePreference } from "../../lib/usePreference";
import { useCodecHealthStore } from "../../store/useCodecHealthStore";

const CODECS: ReadonlyArray<{ value: string; family: VideoCodecFamily; note: StringKey }> = [
  { value: "H.264", family: "h264", note: "ios_codec_h264_note" },
  { value: "VP9", family: "vp9", note: "ios_codec_vp9_note" },
  { value: "AV1", family: "av1", note: "ios_codec_av1_note" },
];

/** The first iOS that lets an app use Apple's VP9 decoder. */
const VP9_SINCE = [26, 2] as const;

const isBeforeVp9 = (system: string): boolean => {
  const [major = 0, minor = 0] = (/\d+(\.\d+)*/.exec(system)?.[0] ?? "").split(".").map(Number);
  return major < VP9_SINCE[0] || (major === VP9_SINCE[0] && minor < VP9_SINCE[1]);
};

/** Whether an update would bring VP9; until iOS has said its version, it isn't promised. */
function useUpdateBringsVp9(): boolean {
  const [brings, setBrings] = useState(false);
  useEffect(() => {
    let current = true;
    void readDeviceInfo().then((device) => current && setBrings(isBeforeVp9(device.system)), () => {});
    return () => {
      current = false;
    };
  }, []);
  return brings;
}

/** The preferred codec, each with what it costs; one the device can't play stays visible but off. */
export function CodecChoice() {
  const [stored, setCodec] = usePreference(SETTINGS.DEFAULT_VIDEO_CODEC);
  const support = useNativeCodecSupport();
  const updateBringsVp9 = useUpdateBringsVp9();
  const failures = useCodecHealthStore((state) => state.failures);
  // "Auto", which only the desktop offers, plays H.264 here.
  const chosen = CODECS.find((codec) => codec.value === stored && support[codec.family])?.value ?? "H.264";

  return (
    <div role="radiogroup" aria-label={getString("ios_section_video_codec")} data-setting-title={getString("ios_section_video_codec")}>
      {CODECS.map(({ value, family, note }) => {
        const supported = support[family];
        const selected = chosen === value;
        const unsupported = family === "vp9" && updateBringsVp9 ? "ios_codec_vp9_unsupported" : "ios_codec_unsupported";
        const failing = supported && isCodecFailingOnDevice(failures, family);
        return (
          <button
            key={family}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={!supported}
            onClick={() => setCodec(value)}
            className="flex w-full items-center gap-4 px-5 py-3.5 text-start disabled:opacity-50"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-chrome-neutral-200">
                {value}
                {family === "h264" && (
                  <span className="ms-2 text-xs font-normal text-chrome-neutral-400">{getString("settings_option_default")}</span>
                )}
              </span>
              <span className="mt-0.5 block text-xs text-chrome-neutral-400">
                {failing
                  ? getString("settings_codec_failing_desc", value)
                  : getString(supported ? note : unsupported)}
              </span>
            </span>
            {selected && <Check className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
