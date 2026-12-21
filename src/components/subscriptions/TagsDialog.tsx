import { useMemo, useState } from "react";
import { ListFilter, PanelLeft, Plus, Tag } from "lucide-react";

import { channelCountLabel } from "../../lib/channelGroupLabels";
import { joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import type { SavedFeed } from "../../lib/subscriptionSavedFeeds";
import { followedCount, type ChannelTag } from "../../lib/subscriptionTags";
import { filterSummary } from "../../lib/tagFilterSummary";
import type { SubscribedChannel } from "../../store/useSubscriptionStore";
import { Button } from "../ui/Button";
import { ChannelChecklist } from "./ChannelChecklist";
import { SortableNameList } from "./SortableNameList";

interface TagsDialogProps {
  tags: ChannelTag[];
  channels: SubscribedChannel[];
  onClose: () => void;
  /** Makes a tag when `oldName` is null. */
  onSave: (oldName: string | null, name: string, channelIds: string[]) => Promise<void>;
  onDelete: (name: string) => void;
  onMove: (from: number, to: number) => void;
  feeds: SavedFeed[];
  onDeleteFeed: (name: string) => void;
  onMoveFeed: (from: number, to: number) => void;
  onTogglePinnedFeed: (name: string) => void;
}

/** Makes, edits, orders and deletes the viewer's channel tags, and ticks many channels into one at a time. */
export function TagsDialog({ tags, channels, onClose, onSave, onDelete, onMove, feeds, onDeleteFeed, onMoveFeed, onTogglePinnedFeed }: TagsDialogProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [channelSearch, setChannelSearch] = useState("");
  const followed = useMemo(() => new Set(channels.map((channel) => channel.id)), [channels]);

  const open = (tag: ChannelTag | null) => {
    setEditing(tag?.name ?? null);
    setDraftName(tag?.name ?? "");
    setCheckedIds(new Set(tag?.channelIds ?? []));
    setChannelSearch("");
  };

  const name = draftName.trim();
  const nameTaken = name !== editing && tags.some((tag) => tag.name === name);
  const canSave = name !== "" && !nameTaken;

  const toggleChannel = (channelId: string) =>
    setCheckedIds((current) => {
      const next = new Set(current);
      if (next.has(channelId)) next.delete(channelId);
      else next.add(channelId);
      return next;
    });

  const handleSave = async () => {
    if (!canSave) return;
    await onSave(editing, name, [...checkedIds]);
    open(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-chrome-black/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={getString("subscriptions_tags_manage")}
        className="grid h-[86vh] w-full max-w-4xl grid-cols-1 overflow-hidden rounded-2xl border border-outline-soft bg-surface-container md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]"
      >
        <section className="flex min-h-0 flex-col border-b border-outline-soft p-5 md:border-b-0 md:border-e">
          <h3 className="mb-4 text-lg font-semibold text-chrome-neutral-100">{getString("subscriptions_tags_manage")}</h3>

          <Button variant="tonal" className="mb-4 justify-start" onClick={() => open(null)}>
            <Plus size={16} />
            {getString("subscriptions_tags_new")}
          </Button>

          {tags.length > 1 ? <p className="mb-3 text-xs text-chrome-neutral-400">{getString("subscriptions_tags_drag_hint")}</p> : null}

          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden rounded-lg border border-chrome-neutral-800 bg-surface-container-low">
            {tags.length > 0 ? (
              <SortableNameList
                items={tags.map((tag) => ({ name: tag.name, detail: channelCountLabel(followedCount(tag, followed)) }))}
                icon={<Tag size={15} />}
                edit={{
                  label: getString("subscriptions_tags_edit"),
                  onEdit: (tagName) => open(tags.find((tag) => tag.name === tagName) ?? null),
                }}
                onDelete={(tagName) => {
                  if (editing === tagName) open(null);
                  onDelete(tagName);
                }}
                onMove={onMove}
              />
            ) : (
              <p className="p-4 text-sm text-chrome-neutral-400">{getString("subscriptions_tags_empty")}</p>
            )}
          </div>

          <h4 className="mb-1 mt-4 text-sm font-semibold text-chrome-neutral-100">{getString("subscriptions_feeds")}</h4>
          <p className="mb-3 text-xs text-chrome-neutral-400">{getString("subscriptions_feeds_hint")}</p>
          {feeds.length > 0 ? (
            <div className="max-h-[30%] shrink-0 overflow-y-auto overflow-x-hidden rounded-lg border border-chrome-neutral-800 bg-surface-container-low">
              <SortableNameList
                items={feeds.map((feed) => ({
                  name: feed.name,
                  detail: joinIsolated([feed.pinned && getString("subscriptions_feed_pinned"), filterSummary(feed.filter)], " · "),
                  actions: [{
                    id: "pin",
                    label: getString(feed.pinned ? "subscriptions_feed_unpin" : "subscriptions_feed_pin"),
                    icon: <PanelLeft size={16} />,
                    onSelect: () => onTogglePinnedFeed(feed.name),
                  }],
                }))}
                icon={<ListFilter size={15} />}
                onDelete={onDeleteFeed}
                onMove={onMoveFeed}
              />
            </div>
          ) : null}
        </section>

        <section className="flex min-h-0 flex-col p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-chrome-neutral-100">
              {getString(editing === null ? "subscriptions_tags_new" : "subscriptions_tags_edit")}
            </h3>
            <Button variant="ghost" size="md" onClick={onClose}>
              {getString("close")}
            </Button>
          </div>

          <input
            value={draftName}
            onChange={(event) => setDraftName(event.target.value)}
            placeholder={getString("subscriptions_tags_name")}
            aria-invalid={nameTaken}
            dir="auto"
            className="mb-3 h-10 rounded-lg border border-chrome-neutral-800 bg-surface-container-low px-3 text-sm font-medium text-chrome-neutral-100 outline-none transition-colors duration-200 ease-out placeholder:text-chrome-neutral-500 focus:border-chrome-neutral-700"
          />
          {nameTaken ? (
            <p role="alert" className="-mt-1.5 mb-3 text-xs text-chrome-red-400">{getString("subscriptions_tags_name_taken")}</p>
          ) : null}

          <ChannelChecklist
            channels={channels}
            checkedIds={checkedIds}
            onToggle={toggleChannel}
            query={channelSearch}
            onQueryChange={setChannelSearch}
          />

          <div className="mt-4 flex justify-end gap-2">
            <Button disabled={!canSave} onClick={handleSave}>
              {getString(editing === null ? "subscriptions_tags_create" : "subscriptions_tags_save")}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
