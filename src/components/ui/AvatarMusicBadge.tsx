import { Music } from "lucide-react";
import { getString } from "../../lib/i18n/index";

const SIZES = {
  sm: { box: "h-3 w-3", icon: 7 },
  md: { box: "h-4 w-4", icon: 10 },
} as const;

/** Marks a followed YouTube Music artist on its avatar, as Flow for Android does. Its parent is `relative`. */
export function AvatarMusicBadge({ size }: { size: keyof typeof SIZES }) {
  const { box, icon } = SIZES[size];
  return (
    <span
      role="img"
      aria-label={getString("subscriptions_artist_badge")}
      className={`absolute -bottom-0.5 -end-0.5 grid ${box} place-items-center rounded-full bg-primary text-on-primary ring-2 ring-background`}
    >
      <Music size={icon} strokeWidth={2.75} aria-hidden="true" />
    </span>
  );
}
