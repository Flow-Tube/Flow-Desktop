import { lazy, Suspense, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, MessageSquare } from "lucide-react";
import { getString } from "../../lib/i18n/index";
import { commentSourceKey, useCommentsStore } from "../../store/useCommentsStore";

const CommentsSection = lazy(() => import("./CommentsSection"));

/**
 * Collapsible comments card for phone / single-column watch layouts. Starts collapsed so comments
 * are not fetched or rendered above related videos until the user explicitly expands them.
 */
export function CollapsibleComments({ videoId }: { videoId: string }) {
  // Track which video was expanded so navigating to another video collapses synchronously on the
  // first render without mounting or fetching comments for the new video.
  const [expandedVideoId, setExpandedVideoId] = useState<string | null>(null);
  const expanded = expandedVideoId === videoId;

  // Read cached count only — never triggers a fetch while collapsed.
  const cached = useCommentsStore((state) => state.entries[commentSourceKey({ kind: "video", videoId })]);
  const countLabel =
    cached?.totalCount != null
      ? cached.totalCount.toLocaleString()
      : cached?.countText || (cached && cached.comments.length > 0 ? String(cached.comments.length) : null);

  if (!expanded) {
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={() => setExpandedVideoId(videoId)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl bg-surface-row px-4 py-3.5 text-start transition-colors duration-200 ease-out hover:bg-surface-row-hover active:bg-surface-row-hover"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <MessageSquare size={18} className="shrink-0 text-chrome-neutral-300" />
          <span className="text-sm font-semibold text-chrome-neutral-100">{getString("watch_comments")}</span>
          {countLabel && <span className="text-xs font-medium text-chrome-neutral-400">{countLabel}</span>}
        </span>
        <ChevronDown size={18} className="shrink-0 text-chrome-neutral-400" />
      </button>
    );
  }

  return (
    <div className="rounded-2xl bg-surface-row p-4">
      <button
        type="button"
        aria-expanded={true}
        onClick={() => setExpandedVideoId(null)}
        className="mb-2 flex w-full items-center justify-between gap-3 text-start text-chrome-neutral-300 transition-colors hover:text-chrome-neutral-100"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <MessageSquare size={18} className="shrink-0 text-chrome-neutral-300" />
          <span className="text-sm font-semibold text-chrome-neutral-100">{getString("watch_comments")}</span>
          {countLabel && <span className="text-xs font-medium text-chrome-neutral-400">{countLabel}</span>}
        </span>
        <ChevronUp size={18} className="shrink-0 text-chrome-neutral-400" />
      </button>
      <Suspense
        fallback={
          <div className="flex justify-center py-6">
            <Loader2 className="animate-spin text-chrome-neutral-500" size={24} />
          </div>
        }
      >
        <CommentsSection videoId={videoId} hideHeader={false} onClose={() => setExpandedVideoId(null)} />
      </Suspense>
    </div>
  );
}
