import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bookmark, Trash2 } from "lucide-react";

import { CommentItem } from "../components/watch/CommentItem";
import { EmptyState } from "../components/ui/EmptyState";
import { SearchInput } from "../components/ui/SearchInput";
import { getString } from "../lib/i18n/index";
import { openExternal } from "../lib/openExternal";
import { youtubePostUrl } from "../lib/youtubeUrl";
import { matchingComments, useSavedCommentsStore, type SavedComment } from "../store/useSavedCommentsStore";
import { useUiStore } from "../store/useUiStore";


/** Every comment kept on this device, each with the way back to where it was written. */
export default function SavedComments() {
  const items = useSavedCommentsStore((state) => state.items);
  const loaded = useSavedCommentsStore((state) => state.loaded);
  const load = useSavedCommentsStore((state) => state.load);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => matchingComments(items, query), [items, query]);
  useEffect(() => void load(), [load]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-6 pt-4">
      <h1 className="text-2xl font-bold tracking-tight text-chrome-neutral-100">{getString("ios_saved_comments")}</h1>
      {items.length > 0 && (
        <SearchInput
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={getString("ios_saved_comments_search")}
          aria-label={getString("ios_saved_comments_search")}
        />
      )}
      {loaded && items.length === 0 && (
        <EmptyState icon={Bookmark} title={getString("ios_saved_comments_empty")} body={getString("ios_saved_comments_empty_body")} />
      )}
      {items.length > 0 && shown.length === 0 && (
        <p className="py-10 text-center text-sm text-chrome-neutral-400">{getString("ios_saved_comments_no_match")}</p>
      )}
      {shown.map((saved) => (
        <SavedRow key={saved.comment.id} saved={saved} />
      ))}
    </div>
  );
}

function SavedRow({ saved }: { saved: SavedComment }) {
  const navigate = useNavigate();
  const { remove, restore } = useSavedCommentsStore.getState();
  const [expanded, setExpanded] = useState(false);
  const { comment, target } = saved;
  const open = () => {
    // A post has no page of its own here.
    if (target.kind === "post") void openExternal(youtubePostUrl(target.id));
    else navigate(`${target.kind === "short" ? "/shorts" : "/watch"}/${target.id}`);
  };
  const discard = () => {
    remove(comment.id);
    useUiStore.getState().showToast({
      message: getString("ios_saved_comment_removed"),
      actions: [{ label: getString("undo"), onSelect: () => restore(saved) }],
    });
  };
  return (
    <article className="rounded-2xl bg-surface-row p-4">
      <CommentItem comment={comment} textExpanded={expanded} onExpandText={() => setExpanded(true)} />
      <div className="mt-3 flex items-center gap-2 border-t border-outline-soft pt-2">
        <button type="button" onClick={open} className="min-w-0 flex-1 py-1 text-start">
          <span dir="auto" className="block truncate text-sm font-medium text-chrome-neutral-100">
            {target.title || getString("ios_saved_comment_open")}
          </span>
          {target.channelName && <span dir="auto" className="block truncate text-xs text-chrome-neutral-400">{target.channelName}</span>}
        </button>
        <button type="button" aria-label={getString("remove")} onClick={discard} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-chrome-neutral-400">
          <Trash2 size={17} />
        </button>
      </div>
    </article>
  );
}
