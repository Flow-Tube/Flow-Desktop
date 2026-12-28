import { useEffect, useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { useShortsEnabled } from "../../lib/useShortsContent";
import { useChannelShortsStore } from "../../store/useChannelShortsStore";
import { useSubscriptionStore } from "../../store/useSubscriptionStore";

/**
 * Per-channel Shorts allowlist shown inside Settings -> Feeds & content -> Shorts when Shorts are
 * globally banned (`SHORTS_CONTENT_ENABLED = "false"`).
 */
export function ShortsAllowlistPanel() {
  const shortsEnabled = useShortsEnabled();
  const allowed = useChannelShortsStore((s) => s.allowed);
  const allowedEntries = useChannelShortsStore((s) => s.allowedEntries);
  const loaded = useChannelShortsStore((s) => s.loaded);
  const subscriptions = useSubscriptionStore((s) => s.subscriptions);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!loaded) void useChannelShortsStore.getState().load();
    if (useSubscriptionStore.getState().subscriptions.length === 0) {
      void useSubscriptionStore.getState().loadSubscriptions();
    }
  }, [loaded]);

  const videoSubs = useMemo(
    () => subscriptions.filter((sub) => !sub.isMusic && !allowed.has(sub.id.replace("channel:", ""))),
    [subscriptions, allowed],
  );

  const filteredSubs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return videoSubs.slice(0, 8);
    return videoSubs.filter((sub) => sub.name.toLowerCase().includes(q)).slice(0, 12);
  }, [videoSubs, query]);

  if (shortsEnabled) return null;

  return (
    <div className="space-y-3 border-t border-outline-soft px-4 py-3.5" data-shorts-allowlist-panel>
      <div className="space-y-0.5">
        <p className="text-sm font-medium text-chrome-neutral-100">{getString("ios_shorts_allowed_channels")}</p>
        <p className="text-xs leading-relaxed text-chrome-neutral-400">
          {getString("ios_shorts_allowed_channels_summary")}
        </p>
      </div>

      {allowedEntries.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {allowedEntries.map((entry) => (
            <span
              key={entry.id}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-surface-container-high ps-3 pe-1.5 py-1 text-xs font-medium text-chrome-neutral-100"
            >
              <span className="truncate">{entry.name}</span>
              <button
                type="button"
                aria-label={getString("ios_shorts_block_channel")}
                onClick={() => void useChannelShortsStore.getState().toggleAllowed(entry.id)}
                className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-chrome-neutral-400 active:bg-surface-container-highest"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-chrome-neutral-500">{getString("ios_shorts_allowed_channels_empty")}</p>
      )}

      {videoSubs.length > 0 && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-2 rounded-xl bg-surface-container-low px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-chrome-neutral-500" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={getString("ios_shorts_allow_search_placeholder")}
              className="min-w-0 flex-1 bg-transparent text-sm text-chrome-neutral-100 placeholder:text-chrome-neutral-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label={getString("channel_search_clear")}
                onClick={() => setQuery("")}
                className="text-chrome-neutral-400"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {filteredSubs.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() =>
                  void useChannelShortsStore.getState().toggleAllowed(sub.id, {
                    name: sub.name,
                    avatarUrl: sub.avatarUrl,
                  })
                }
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-outline-soft bg-surface-container-low px-2.5 py-1 text-xs font-medium text-chrome-neutral-200 active:bg-surface-container-high"
              >
                <Plus className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="truncate">{sub.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
