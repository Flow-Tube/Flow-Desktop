import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { InfoDialog } from "../ui/InfoDialog";
import { TextInput } from "../ui/TextInput";
import { channelCountLabel } from "../../lib/channelGroupLabels";
import { getString } from "../../lib/i18n/index";
import { followedCount } from "../../lib/subscriptionTags";
import { useChannelTags } from "../../lib/useChannelTags";
import { useSubscriptionStore } from "../../store/useSubscriptionStore";

interface ChannelTagsDialogProps {
  channelId: string;
  channelName: string;
  onClose: () => void;
}

/** Which of the viewer's tags this channel carries, changed as each box is ticked. */
export function ChannelTagsDialog({ channelId, channelName, onClose }: ChannelTagsDialogProps) {
  const { tags, save, setChannelTagged } = useChannelTags();
  const subscriptions = useSubscriptionStore((state) => state.subscriptions);
  const followed = useMemo(() => new Set(subscriptions.map((channel) => channel.id)), [subscriptions]);
  const [newName, setNewName] = useState("");
  const name = newName.trim();
  const existing = tags.find((tag) => tag.name === name);

  const submitNew = () => {
    if (!name) return;
    if (existing) setChannelTagged(name, channelId, true);
    else void save(null, name, [channelId]);
    setNewName("");
  };

  return (
    <InfoDialog title={getString("channel_tags")} closeLabel={getString("close")} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p dir="auto" className="line-clamp-1 text-sm text-chrome-neutral-400">{channelName}</p>

        {tags.length > 0 ? (
          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-chrome-neutral-800 bg-surface-container-low">
            {tags.map((tag) => {
              const tagged = tag.channelIds.includes(channelId);
              return (
                <Checkbox
                  key={tag.name}
                  checked={tagged}
                  onChange={() => setChannelTagged(tag.name, channelId, !tagged)}
                  className="px-3 py-2 transition-colors duration-200 ease-out hover:bg-surface-container"
                >
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="line-clamp-1 text-sm font-medium text-chrome-neutral-100">{tag.name}</span>
                    <span className="text-xs text-chrome-neutral-400">{channelCountLabel(followedCount(tag, followed))}</span>
                  </span>
                </Checkbox>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-chrome-neutral-400">{getString("subscriptions_tags_empty")}</p>
        )}

        <div className="flex items-center gap-2">
          <TextInput
            value={newName}
            onChange={setNewName}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitNew();
            }}
            placeholder={getString("subscriptions_tags_name")}
            className="min-w-0 flex-1"
          />
          <Button variant="tonal" size="sm" disabled={!name} onClick={submitNew}>
            <Plus size={15} />
            {getString(existing ? "channel_tags_add" : "subscriptions_tags_create")}
          </Button>
        </div>
      </div>
    </InfoDialog>
  );
}
