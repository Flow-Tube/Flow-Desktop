import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ListX, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";

import type { TitleList } from "../../../lib/api/titleLists";
import { getString } from "../../../lib/i18n/index";
import { useDynamicList } from "../../../lib/titles/useDynamicList";
import { useTitleListsStore } from "../../../store/useTitleListsStore";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { TitleGrid } from "../TitleGrid";
import { posterId } from "../TitlePosterCard";
import { TitlesLoading } from "../TitleStates";
import { Button } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/ConfirmDialog";
import { EmptyState } from "../../ui/EmptyState";
import { IconButton } from "../../ui/IconButton";
import { LoadMoreRow } from "../../ui/LoadMoreRow";
import { PickForMeButton } from "../pick/PickForMeButton";
import { DynamicListDialog } from "./DynamicListDialog";

/** A dynamic list: its titles worked out from its rules each time it opens (Q12). */
export function DynamicListPage({ list }: { list: TitleList & { rules: NonNullable<TitleList["rules"]> } }) {
  const navigate = useNavigate();
  const { rename, remove, setRules } = useTitleListsStore();
  const library = useTitlesStore((s) => s.library);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  const { items, failed, hasMore, loadingMore, loadMore, retry } = useDynamicList(list.rules);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 pb-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 dir="auto" className="truncate text-3xl font-bold tracking-tight text-chrome-neutral-100">
              {list.name}
            </h1>
            <p className="flex items-center gap-1.5 text-sm text-chrome-neutral-400">
              <Sparkles size={14} className="text-primary" aria-hidden />
              {getString(list.rules.scope === "tmdb" ? "titles_dynamic_from_tmdb" : "titles_dynamic_from_mine")}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {items && items.length > 0 ? <PickForMeButton source={list.id} /> : null}
            <IconButton aria-label={getString("titles_dynamic_edit")} title={getString("titles_dynamic_edit")} onClick={() => setEditing(true)}>
              <SlidersHorizontal size={18} />
            </IconButton>
            <IconButton aria-label={getString("titles_list_delete")} title={getString("titles_list_delete")} onClick={() => setDeleting(true)}>
              <Trash2 size={18} />
            </IconButton>
          </div>
        </div>
        {failed && !items ? (
          <EmptyState icon={ListX} title={getString("titles_list_failed")}>
            <Button variant="tonal" onClick={retry}>
              {getString("retry")}
            </Button>
          </EmptyState>
        ) : !items ? (
          <TitlesLoading rows={2} />
        ) : items.length === 0 ? (
          <EmptyState icon={Sparkles} title={getString("titles_dynamic_empty_title")} body={getString("titles_dynamic_empty_body")} />
        ) : (
          <>
            <TitleGrid items={items} savedIds={savedIds} idOf={posterId} />
            <LoadMoreRow
              hasMore={hasMore}
              loading={loadingMore}
              failed={failed}
              onLoadMore={loadMore}
              loadingText={getString("loading")}
              failedText={getString("titles_list_failed")}
            />
          </>
        )}
      </div>
      {editing ? (
        <DynamicListDialog
          title={getString("titles_dynamic_edit")}
          name={list.name}
          rules={list.rules}
          onSave={async (name, rules) => {
            if (name !== list.name) await rename(list.id, name);
            return setRules(list.id, rules);
          }}
          onClose={() => setEditing(false)}
        />
      ) : null}
      {deleting ? (
        <ConfirmDialog
          icon={Trash2}
          title={getString("titles_list_delete_title")}
          message={getString("titles_list_delete_body", list.name)}
          confirmLabel={getString("titles_list_delete")}
          cancelLabel={getString("cancel")}
          destructive
          onConfirm={() => {
            setDeleting(false);
            void remove(list.id).then(() => navigate("/library/titles?tab=lists", { replace: true }));
          }}
          onCancel={() => setDeleting(false)}
        />
      ) : null}
    </div>
  );
}
