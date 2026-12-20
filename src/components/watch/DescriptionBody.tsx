import { useMemo } from "react";

import { descriptionBlocks } from "../../lib/descriptionBlocks";
import type { RichText } from "../../types/video";
import { RichValue } from "./LinkedText";
import { VideoLinkCard } from "./VideoLinkCard";

/**
 * The description's text with each video link that ends its line lifted into a card, as Flow for
 * Android shows it. Collapsed, only the first stretch of text shows, cut at three lines.
 */
export function DescriptionBody({ value, videoId, expanded }: { value: RichText; videoId: string; expanded: boolean }) {
  const blocks = useMemo(() => descriptionBlocks(value, videoId), [value, videoId]);
  if (!expanded) {
    const first = blocks.find((block) => block.kind === "text");
    return first?.kind === "text" ? (
      <div className="line-clamp-3 select-text text-chrome-neutral-200">
        <RichValue value={first.text} />
      </div>
    ) : null;
  }
  return (
    <div className="flex select-text flex-col gap-3 text-chrome-neutral-200">
      {blocks.map((block, index) =>
        block.kind === "text" ? (
          <RichValue key={index} value={block.text} />
        ) : (
          <VideoLinkCard key={index} videoId={block.videoId} startSeconds={block.startSeconds} title={block.title} />
        ),
      )}
    </div>
  );
}
