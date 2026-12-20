import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from "lucide-react";

import { channelCountLabel } from "../../lib/channelGroupLabels";
import { getString } from "../../lib/i18n/index";
import type { SubscribedChannel, SubscriptionGroup } from "../../store/useSubscriptionStore";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { SearchInput } from "../ui/SearchInput";
import { ChannelAvatarImage, getAvatarUrl } from "./ChannelAvatarImage";

interface GroupsDialogProps {
  groups: SubscriptionGroup[];
  channels: SubscribedChannel[];
  editingGroup: SubscriptionGroup | null;
  onEdit: (group: SubscriptionGroup | null) => void;
  onClose: () => void;
  onCreate: (name: string, channelIds: string[]) => Promise<void>;
  onUpdate: (oldName: string, name: string, channelIds: string[]) => Promise<void>;
  onDelete: (name: string) => void;
  onMove: (name: string, direction: -1 | 1) => void;
}

/** Makes, edits, orders and deletes the viewer's subscription groups. */
export function GroupsDialog({
  groups,
  channels,
  editingGroup,
  onEdit,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
  onMove,
}: GroupsDialogProps) {
  const [draftName, setDraftName] = useState("");
  const [selectedChannelIds, setSelectedChannelIds] = useState<Set<string>>(new Set());
  const [channelSearch, setChannelSearch] = useState("");

  const resetDraft = () => {
    setDraftName("");
    setSelectedChannelIds(new Set());
    setChannelSearch("");
    onEdit(null);
  };

  useEffect(() => {
    setDraftName(editingGroup?.name || "");
    setSelectedChannelIds(new Set(editingGroup?.channelIds || []));
    setChannelSearch("");
  }, [editingGroup]);

  const filteredChannels = useMemo(() => {
    const query = channelSearch.trim().toLowerCase();
    if (!query) return channels;
    return channels.filter((channel) => channel.name.toLowerCase().includes(query));
  }, [channelSearch, channels]);

  const canSave = draftName.trim() && selectedChannelIds.size > 0;

  const toggleChannel = (channelId: string) => {
    setSelectedChannelIds((current) => {
      const next = new Set(current);
      if (next.has(channelId)) {
        next.delete(channelId);
      } else {
        next.add(channelId);
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!canSave) return;
    const ids = Array.from(selectedChannelIds);
    if (editingGroup) {
      await onUpdate(editingGroup.name, draftName, ids);
    } else {
      await onCreate(draftName, ids);
    }
    resetDraft();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-chrome-black/70 p-4">
      <div className="grid h-[86vh] w-full max-w-4xl grid-cols-1 overflow-hidden rounded-2xl border border-outline-soft bg-surface-container md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section className="flex min-h-0 flex-col border-b border-outline-soft p-5 md:border-b-0 md:border-e">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-chrome-neutral-100">
              {getString("subscriptions_groups_manage")}
            </h3>
          </div>

          <Button variant="tonal" className="mb-4 justify-start" onClick={resetDraft}>
            <Plus size={16} />
            {getString("subscriptions_groups_new")}
          </Button>

          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-chrome-neutral-800 bg-surface-container-low">
            {groups.length > 0 ? (
              <div className="divide-y divide-outline-soft">
                {groups.map((group, index) => (
                  <div key={group.name} className="flex items-center gap-2 px-3 py-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-start"
                      onClick={() => onEdit(group)}
                    >
                      <div dir="auto" className="line-clamp-1 text-sm font-medium text-chrome-neutral-100">{group.name}</div>
                      <div className="text-xs text-chrome-neutral-400">{channelCountLabel(group.channelIds.length)}</div>
                    </button>
                    <Button variant="ghost" size="sm" disabled={index === 0} onClick={() => onMove(group.name, -1)}>
                      <ChevronUp size={15} />
                    </Button>
                    <Button variant="ghost" size="sm" disabled={index === groups.length - 1} onClick={() => onMove(group.name, 1)}>
                      <ChevronDown size={15} />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => onEdit(group)}>
                      <Pencil size={15} />
                    </Button>
                    <Button variant="ghost" size="sm" className="text-chrome-red-400 hover:bg-chrome-red-950/30" onClick={() => onDelete(group.name)}>
                      <Trash2 size={15} />
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="p-4 text-sm text-chrome-neutral-400">
                {getString("subscriptions_groups_empty")}
              </p>
            )}
          </div>
        </section>

        <section className="flex min-h-0 flex-col p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-chrome-neutral-100">
              {editingGroup ? getString("subscriptions_groups_edit") : getString("subscriptions_groups_new")}
            </h3>
            <Button variant="ghost" size="md" onClick={onClose}>
              {getString("close")}
            </Button>
          </div>

          <input
            value={draftName}
            onChange={(event) => setDraftName(event.target.value)}
            placeholder={getString("subscriptions_groups_name")}
            className="mb-3 h-10 rounded-lg border border-chrome-neutral-800 bg-surface-container-low px-3 text-sm font-medium text-chrome-neutral-100 outline-none transition-colors duration-200 ease-out placeholder:text-chrome-neutral-500 focus:border-chrome-neutral-700"
          />

          <SearchInput
            value={channelSearch}
            onChange={(event) => setChannelSearch(event.target.value)}
            placeholder={getString("subscriptions_groups_search")}
            containerClassName="mb-3"
          />

          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-chrome-neutral-800 bg-surface-container-low">
            <div className="divide-y divide-outline-soft">
              {filteredChannels.map((channel) => {
                const avatarUrl = getAvatarUrl(channel.avatarUrl);
                const selected = selectedChannelIds.has(channel.id);
                const initial = channel.name.charAt(0).toUpperCase();

                return (
                  <Checkbox
                    key={channel.id}
                    checked={selected}
                    onChange={() => toggleChannel(channel.id)}
                    className="px-3 py-2 transition-colors duration-200 ease-out hover:bg-surface-container"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-container-high text-xs font-semibold text-chrome-neutral-300">
                      {avatarUrl ? (
                        <ChannelAvatarImage src={avatarUrl} name={channel.name} />
                      ) : (
                        initial
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span dir="auto" className="line-clamp-1 text-sm font-medium text-chrome-neutral-100">{channel.name}</span>
                      <span className="line-clamp-1 text-xs text-chrome-neutral-400">
                        {channel.subscriberCountText || getString("subscriptions_subscribers_unavailable")}
                      </span>
                    </span>
                  </Checkbox>
                );
              })}
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <Button disabled={!canSave} onClick={handleSave}>
              {editingGroup ? getString("subscriptions_groups_save") : getString("subscriptions_groups_create")}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
