import { Link2 } from "lucide-react";
import { joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { useRichTargetHandler } from "../../lib/useRichTargetHandler";
import type { DescriptionMention } from "../../types/video";
import { VideoLinkCard } from "./VideoLinkCard";

/** The site a link leads to, for the line under its title. */
export function mentionHost(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function LinkMentionCard({ mention }: { mention: DescriptionMention }) {
  const openTarget = useRichTargetHandler();
  const image = useProxiedImageUrl(mention.imageUrl ?? null);
  const host = mention.target.kind === "url" ? mentionHost(mention.target.url) : null;
  const caption = joinIsolated([mention.subtitle, host]);
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        openTarget(mention.target);
      }}
      className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-[var(--desc-raised)] p-3 text-start transition-opacity duration-200 ease-out hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="grid aspect-video w-24 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-container-highest text-chrome-neutral-400">
        {image ? <img src={image} alt="" className="h-full w-full object-cover" /> : <Link2 className="h-5 w-5" />}
      </span>
      <span className="min-w-0">
        <span dir="auto" className="block truncate text-sm font-medium text-chrome-neutral-100">{mention.title}</span>
        {caption && <span dir="auto" className="block truncate text-xs text-chrome-neutral-400">{caption}</span>}
      </span>
    </button>
  );
}

/** The videos and links the creator mentions, as YouTube lists them above the channel. */
export function DescriptionMentions({ mentions }: { mentions: DescriptionMention[] }) {
  if (mentions.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-semibold text-chrome-neutral-400">{getString("description_mentions")}</span>
      <div className="grid gap-2 sm:grid-cols-2">
        {mentions.map((mention, index) =>
          mention.target.kind === "video" ? (
            <VideoLinkCard
              key={index}
              videoId={mention.target.videoId}
              startSeconds={mention.target.startSeconds ?? null}
              title={mention.title}
              subtitle={joinIsolated([mention.subtitle, mention.detail])}
              lengthText={mention.lengthText}
            />
          ) : (
            <LinkMentionCard key={index} mention={mention} />
          ),
        )}
      </div>
    </div>
  );
}
