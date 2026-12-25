import { createContext, useContext, useEffect, useState } from "react";
import { Bookmark, ThumbsUp } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { useSavedCommentsStore, type CommentTarget } from "../../store/useSavedCommentsStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import type { Comment } from "../../types/video";
import { Chip } from "../ui/Chip";
import { CommentItem } from "./CommentItem";

/** What the comments of a list were written under; without it they can't be kept. */
export const CommentTargetContext = createContext<CommentTarget | null>(null);

export function useCommentTarget(videoId: string, short: boolean, postId?: string | null): CommentTarget {
  const video = usePlayerStore((state) => (state.currentVideo?.id === videoId ? state.currentVideo : null));
  return {
    kind: postId ? "post" : short ? "short" : "video",
    id: postId ?? videoId,
    title: video?.title ?? "",
    channelName: video?.channelName ?? "",
    channelId: video?.channelId ?? null,
    durationSeconds: video?.durationSeconds ?? null,
  };
}

/** The comment's thumb and likes. A tap keeps the comment on this device; YouTube never hears of it. */
export function CommentSaveButton({ comment, likes, small }: { comment: Comment; likes: string | null; small: boolean }) {
  const target = useContext(CommentTargetContext);
  const saved = useSavedCommentsStore((state) => state.items.some((item) => item.comment.id === comment.id));
  const toggle = useSavedCommentsStore((state) => state.toggle);
  const icon = <ThumbsUp size={small ? 12 : 14} fill={saved ? "currentColor" : "none"} />;
  if (!target || !comment.id) return likes ? <span className="flex items-center gap-1">{icon} {likes}</span> : null;
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={getString(saved ? "ios_comment_unsave" : "ios_comment_save")}
      onClick={() => toggle(comment, target)}
      className={`-my-2 -ms-2 flex items-center gap-1.5 rounded-full px-2 py-2 transition-transform active:scale-95 ${saved ? "text-primary" : ""}`}
    >
      {icon} {likes}
    </button>
  );
}

/** A chip over the comments that lists the ones kept here. */
export function SavedCommentsHere() {
  const target = useContext(CommentTargetContext);
  const items = useSavedCommentsStore((state) => state.items);
  const load = useSavedCommentsStore((state) => state.load);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => void load(), [load]);
  const here = items.filter((item) => item.target.id === target?.id);
  if (here.length === 0) return null;
  return (
    <div className="space-y-4">
      <Chip active={open} onClick={() => setOpen((shown) => !shown)}>
        <span className="flex items-center gap-1.5">
          <Bookmark size={14} />
          {getString("ios_comments_saved_here", here.length)}
        </span>
      </Chip>
      {open && (
        <div className="space-y-4 rounded-2xl bg-surface-container-low p-4">
          {here.map(({ comment }) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              textExpanded={expanded.has(comment.id)}
              onExpandText={() => setExpanded((ids) => new Set(ids).add(comment.id))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
