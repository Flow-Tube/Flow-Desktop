import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";

import { codecFamily } from "../../lib/codecHealth";
import { formatBytes } from "../../lib/downloadOptions";
import { getString } from "../../lib/i18n/index";
import { useNativeCodecSupport } from "../../lib/nativeCodecs";
import { playerVideo } from "../../lib/nativePip";
import {
  CODEC_NAMES,
  codecQualityLabel,
  enabledCodecs,
  estimatedBytes,
  groupByHeight,
  playableVariants,
  qualityName,
  variantAtSize,
} from "../../lib/nativeQualityMenu";
import { SETTINGS } from "../../lib/settings/schema";
import { useBoolPref, usePreference } from "../../lib/usePreference";
import type { StreamVariant } from "../../types/video";
import { CheckRow } from "./CheckRow";

const SIZE_POLL_MS = 1000;

/** The streams the menu offers on this device with the codecs switched on in Settings. */
export function useOfferedQualities(qualities: StreamVariant[]): StreamVariant[] {
  const support = useNativeCodecSupport();
  const [codec] = usePreference(SETTINGS.DEFAULT_VIDEO_CODEC);
  const [fallback] = usePreference(SETTINGS.FALLBACK_VIDEO_CODEC);
  return useMemo(
    () => playableVariants(qualities, enabledCodecs(codec, fallback, support)),
    [qualities, codec, fallback, support],
  );
}

/** The quality on screen now, such as "1080p50", while `watching`. AVPlayer changes it on its own. */
export function useShownQuality(qualities: StreamVariant[], watching: boolean): string | null {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (!watching) return;
    const read = () => {
      const video = playerVideo();
      const variant = video ? variantAtSize(qualities, video.videoWidth, video.videoHeight) : null;
      setShown(variant ? qualityName(variant) : null);
    };
    read();
    const timer = window.setInterval(read, SIZE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [qualities, watching]);
  return shown;
}

export function autoQualityLabel(shown: string | null): string {
  return shown ? getString("player_menu_quality_auto_with", shown) : getString("player_menu_quality_auto");
}

interface MobileQualityPaneProps {
  offered: StreamVariant[];
  selectedQualityId: string;
  shownQuality: string | null;
  /** The size of the sound that plays along, to count with each quality. */
  audioBytes: number;
  onSelect: (variant: StreamVariant | "auto") => void;
}

/** The player's Quality menu as on Flow for Android: Auto, then every resolution with its codec. */
export function MobileQualityPane({ offered, selectedQualityId, shownQuality, audioBytes, onSelect }: MobileQualityPaneProps) {
  const [grouped] = useBoolPref(SETTINGS.GROUPED_QUALITY_MENU);
  const [showSizes] = useBoolPref(SETTINGS.QUALITY_MENU_SIZES);
  // A quality the menu no longer offers (its codec was switched off meanwhile) isn't the one playing.
  const auto = !offered.some((variant) => variant.id === selectedQualityId);
  const sizeOf = (variant: StreamVariant) => {
    const bytes = showSizes ? estimatedBytes(variant, audioBytes) : null;
    return bytes ? getString("ios_quality_size_about", formatBytes(bytes)) : undefined;
  };

  return (
    <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/60">
      <CheckRow label={autoQualityLabel(shownQuality)} selected={auto} onClick={() => onSelect("auto")} />
      {!grouped &&
        offered.map((variant) => (
          <CheckRow
            key={variant.id}
            label={codecQualityLabel(variant)}
            subtitle={sizeOf(variant)}
            selected={selectedQualityId === variant.id}
            onClick={() => onSelect(variant)}
          />
        ))}
      {grouped &&
        groupByHeight(offered).map((group) => (
          <div key={group.height} className="flex min-h-[52px] items-center justify-between gap-3 px-4 py-2">
            <span className="text-[15px] font-medium text-chrome-neutral-100">{`${group.height}p`}</span>
            <span className="flex flex-wrap justify-end gap-2">
              {group.variants.map((variant) => {
                const selected = selectedQualityId === variant.id;
                const fps = qualityName(variant).slice(`${group.height}p`.length);
                return (
                  <button
                    key={variant.id}
                    type="button"
                    aria-pressed={selected}
                    aria-label={codecQualityLabel(variant)}
                    onClick={() => onSelect(variant)}
                    className={`flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium ${
                      selected ? "bg-primary text-on-primary" : "bg-surface-container-highest text-chrome-neutral-200"
                    }`}
                  >
                    {selected && <Check className="h-4 w-4" />}
                    {CODEC_NAMES[codecFamily(variant.mimeType)!]}
                    {fps && <span className="text-xs opacity-75">{fps.trim()}</span>}
                    {showSizes && sizeOf(variant) && <span className="text-xs opacity-75">{sizeOf(variant)}</span>}
                  </button>
                );
              })}
            </span>
          </div>
        ))}
    </div>
  );
}
