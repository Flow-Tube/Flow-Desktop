import type { QualityTier } from "../../lib/qualityTier";

/** The small raised "4K" or "HD" after a resolution, as YouTube's quality menu shows it. */
export function QualityTierMark({ tier }: { tier: QualityTier | null }) {
  if (!tier) return null;
  return <sup className="ms-1 text-[10px] font-bold leading-none">{tier}</sup>;
}
