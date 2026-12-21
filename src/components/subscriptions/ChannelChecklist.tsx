import { useMemo } from "react";

import { getString } from "../../lib/i18n/index";
import type { SubscribedChannel } from "../../store/useSubscriptionStore";
import { Checkbox } from "../ui/Checkbox";
import { SearchInput } from "../ui/SearchInput";
import { ChannelAvatarImage, getAvatarUrl } from "./ChannelAvatarImage";

interface ChannelChecklistProps {
  channels: SubscribedChannel[];
  checkedIds: ReadonlySet<string>;
  onToggle: (channelId: string) => void;
  query: string;
  onQueryChange: (query: string) => void;
}

/** Followed channels with a search field, ticked in or out of a group or tag. */
export function ChannelChecklist({ channels, checkedIds, onToggle, query, onQueryChange }: ChannelChecklistProps) {
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return channels;
    return channels.filter((channel) => channel.name.toLowerCase().includes(needle));
  }, [query, channels]);

  return (
    <>
      <SearchInput
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder={getString("subscriptions_groups_search")}
        containerClassName="mb-3"
      />

      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-chrome-neutral-800 bg-surface-container-low">
        <div className="divide-y divide-outline-soft">
          {shown.map((channel) => {
            const avatarUrl = getAvatarUrl(channel.avatarUrl);
            const initial = channel.name.charAt(0).toUpperCase();

            return (
              <Checkbox
                key={channel.id}
                checked={checkedIds.has(channel.id)}
                onChange={() => onToggle(channel.id)}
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
    </>
  );
}
