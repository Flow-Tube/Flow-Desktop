import type { RankedItem } from "../../../lib/api/recap";
import { useChannelAvatar } from "../../../lib/useChannelAvatar";
import { useProxiedImageUrl } from "../../../lib/useProxiedImageUrl";

/** A channel's or artist's face; its first letter on the raised surface when there is no picture. */
export function Portrait({ item, className }: { item: RankedItem; className: string }) {
  const looked = useChannelAvatar(item.kind === "CHANNEL" && !item.imageUrl ? item.id : null);
  const src = useProxiedImageUrl(item.imageUrl || looked);
  if (!src) {
    return (
      <span className={`story-figure flex shrink-0 items-center justify-center rounded-full bg-surface-container-high text-on-surface-variant ${className}`}>
        {item.name.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return <img src={src} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />;
}

/** A video's thumbnail or a song's cover, or the raised surface in its place. */
export function Artwork({ url, className }: { url: string; className: string }) {
  const src = useProxiedImageUrl(url);
  return src ? <img src={src} alt="" className={`shrink-0 object-cover ${className}`} /> : <span className={`shrink-0 bg-surface-container-high ${className}`} />;
}
