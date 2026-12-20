import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";

import { joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { branchOf, groupPath, groupTree, type GroupPlace } from "../../lib/subscriptionGroupTree";
import type { SubscribedChannel, SubscriptionGroup } from "../../store/useSubscriptionStore";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { SearchInput } from "../ui/SearchInput";
import { Select } from "../ui/Select";
import { ChannelAvatarImage, getAvatarUrl } from "./ChannelAvatarImage";
import { GroupTreeList } from "./GroupTreeList";

interface GroupsDialogProps {
  groups: SubscriptionGroup[];
  channels: SubscribedChannel[];
  editingGroup: SubscriptionGroup | null;
  onEdit: (group: SubscriptionGroup | null) => void;
  onClose: () => void;
  onCreate: (name: string, channelIds: string[], parent: string | null) => Promise<void>;
  /** `parent` is undefined when the group stays where it is. */
  onUpdate: (oldName: string, name: string, channelIds: string[], parent: string | null | undefined) => Promise<void>;
  onDelete: (name: string) => void;
  onPlace: (name: string, place: GroupPlace) => void;
}

/** Makes, edits, nests, orders and deletes the viewer's subscription groups. */
export function GroupsDialog({
  groups,
  channels,
  editingGroup,
  onEdit,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
  onPlace,
}: GroupsDialogProps) {
  const [draftName, setDraftName] = useState("");
  // Undefined until picked, so a group another device moves meanwhile isn't moved back by a save.
  const [draftParent, setDraftParent] = useState<string | null>();
  const [selectedChannelIds, setSelectedChannelIds] = useState<Set<string>>(new Set());
  const [channelSearch, setChannelSearch] = useState("");

  const startNew = (parent: string | null = null) => {
    setDraftName("");
    setDraftParent(parent);
    setSelectedChannelIds(new Set());
    setChannelSearch("");
    onEdit(null);
  };

  useEffect(() => {
    // Back to none is a new group, which startNew fills in.
    if (!editingGroup) return;
    setDraftName(editingGroup.name);
    setDraftParent(undefined);
    setSelectedChannelIds(new Set(editingGroup.channelIds));
    setChannelSearch("");
  }, [editingGroup]);

  const filteredChannels = useMemo(() => {
    const query = channelSearch.trim().toLowerCase();
    if (!query) return channels;
    return channels.filter((channel) => channel.name.toLowerCase().includes(query));
  }, [channelSearch, channels]);

  const tree = useMemo(() => groupTree(groups), [groups]);
  const editingName = editingGroup?.name;
  // A picked group that was deleted since leaves this one at the top level.
  const pickedParent = draftParent && !groups.some((group) => group.name === draftParent) ? null : draftParent;
  const parent = pickedParent === undefined ? tree.find((row) => row.group.name === editingName)?.parent ?? null : pickedParent;
  const parentOptions = useMemo(() => {
    const inside = new Set(editingName === undefined ? [] : branchOf(tree, editingName));
    return [
      { value: "", label: getString("subscriptions_groups_no_parent") },
      ...tree
        .filter((row) => !inside.has(row))
        .map(({ group: { name } }) => ({ value: name, label: joinIsolated(groupPath(tree, name), " / ") })),
    ];
  }, [editingName, tree]);

  const name = draftName.trim();
  const nameTaken = name !== editingName && groups.some((group) => group.name === name);
  const canSave = name !== "" && !nameTaken;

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
      await onUpdate(editingGroup.name, name, ids, pickedParent);
    } else {
      await onCreate(name, ids, parent);
    }
    startNew();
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

          <Button variant="tonal" className="mb-4 justify-start" onClick={() => startNew()}>
            <Plus size={16} />
            {getString("subscriptions_groups_new")}
          </Button>

          {groups.length > 1 ? (
            <p className="mb-3 text-xs text-chrome-neutral-400">{getString("subscriptions_groups_drag_hint")}</p>
          ) : null}

          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden rounded-lg border border-chrome-neutral-800 bg-surface-container-low">
            {groups.length > 0 ? (
              <GroupTreeList
                groups={groups}
                onEdit={onEdit}
                onNewSubgroup={startNew}
                onDelete={(name) => {
                  if (editingGroup?.name === name) startNew();
                  onDelete(name);
                }}
                onPlace={onPlace}
              />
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
            aria-invalid={nameTaken}
            className="mb-3 h-10 rounded-lg border border-chrome-neutral-800 bg-surface-container-low px-3 text-sm font-medium text-chrome-neutral-100 outline-none transition-colors duration-200 ease-out placeholder:text-chrome-neutral-500 focus:border-chrome-neutral-700"
          />
          {nameTaken ? (
            <p role="alert" className="-mt-1.5 mb-3 text-xs text-chrome-red-400">{getString("subscriptions_groups_name_taken")}</p>
          ) : null}

          {parentOptions.length > 1 ? (
            <div className="mb-3 flex items-center justify-between gap-3">
              <span className="shrink-0 text-sm text-chrome-neutral-300">{getString("subscriptions_groups_parent")}</span>
              <Select
                value={parent ?? ""}
                onChange={(value) => setDraftParent(value || null)}
                options={parentOptions}
                className="min-w-0 max-w-[70%]"
              />
            </div>
          ) : null}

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
