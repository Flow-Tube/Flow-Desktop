import { useMemo, useState } from "react";

import { channelCountLabel } from "../../lib/channelGroupLabels";
import { getString } from "../../lib/i18n/index";
import { groupTree } from "../../lib/subscriptionGroupTree";
import { EMPTY_FILTER, filterChannels, isEmptyFilter, roleOf, withRole, type FilterRole, type FilterTerm, type TagFilter } from "../../lib/subscriptionTagFilter";
import { feedOfFilter, type SavedFeed } from "../../lib/subscriptionSavedFeeds";
import type { ChannelTag } from "../../lib/subscriptionTags";
import { filterSummary } from "../../lib/tagFilterSummary";
import type { SubscriptionGroup } from "../../store/useSubscriptionStore";
import { Button } from "../ui/Button";
import { InfoDialog } from "../ui/InfoDialog";
import { SegmentedControl } from "../ui/SegmentedControl";
import { TextInput } from "../ui/TextInput";
import { groupIndent } from "./groupIndent";

type Choice = FilterRole | "off";

interface TagFilterDialogProps {
  filter: TagFilter;
  tags: ChannelTag[];
  /** The groups to offer beside the tags; empty with groups hidden. */
  groups: SubscriptionGroup[];
  /** The channels the filter picks from, to count what it keeps. */
  scopeIds: string[];
  feeds: SavedFeed[];
  onApply: (filter: TagFilter) => void;
  /** Saves the filter under a name, replacing a saved feed of that name. */
  onSaveFeed: (name: string, filter: TagFilter) => void;
  onClose: () => void;
}

function TermRow({ term, depth, choice, onChange }: { term: FilterTerm; depth: number; choice: Choice; onChange: (choice: Choice) => void }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-1.5 pe-3 ${groupIndent(depth)}`}>
      <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-medium text-chrome-neutral-100">{term.name}</span>
      <SegmentedControl<Choice>
        value={choice}
        onChange={onChange}
        label={term.name}
        options={[
          { value: "off", label: getString("subscriptions_filter_off") },
          { value: "any", label: getString("subscriptions_filter_any") },
          { value: "all", label: getString("subscriptions_filter_all") },
          { value: "none", label: getString("subscriptions_filter_not") },
        ]}
      />
    </div>
  );
}

/**
 * Builds a filter from tags, and groups when they show: a channel stays if it is in at least one
 * Any term, in every All term, and in no Not term.
 */
export function TagFilterDialog({ filter, tags, groups, scopeIds, feeds, onApply, onSaveFeed, onClose }: TagFilterDialogProps) {
  const [draft, setDraft] = useState(filter);
  const [feedName, setFeedName] = useState(() => feedOfFilter(feeds, filter)?.name ?? "");
  const trimmedFeedName = feedName.trim();
  const replacesFeed = feeds.some((feed) => feed.name === trimmedFeedName);
  const canSaveFeed = trimmedFeedName !== "" && !isEmptyFilter(draft);
  const rows = useMemo(() => groupTree(groups), [groups]);
  const kept = useMemo(() => filterChannels(draft, { tags, groups }, scopeIds).length, [draft, groups, scopeIds, tags]);
  const summary = filterSummary(draft);

  const row = (term: FilterTerm, depth = 0) => (
    <TermRow
      key={`${term.kind}:${term.name}`}
      term={term}
      depth={depth}
      choice={roleOf(draft, term) ?? "off"}
      onChange={(choice) => setDraft((current) => withRole(current, term, choice === "off" ? null : choice))}
    />
  );

  return (
    <InfoDialog
      title={getString("subscriptions_filter_title")}
      closeLabel={getString("close")}
      onClose={onClose}
      wide
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <TextInput
            value={feedName}
            onChange={setFeedName}
            placeholder={getString("subscriptions_feed_name")}
            className="min-w-0 flex-1 basis-40"
          />
          <Button
            variant="tonal"
            disabled={!canSaveFeed}
            onClick={() => {
              onSaveFeed(trimmedFeedName, draft);
              onApply(draft);
              onClose();
            }}
          >
            {getString(replacesFeed ? "subscriptions_feed_update" : "subscriptions_feed_save")}
          </Button>
          <Button variant="ghost" onClick={() => setDraft(EMPTY_FILTER)}>{getString("subscriptions_filter_clear")}</Button>
          <Button
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            {getString("subscriptions_filter_apply")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-chrome-neutral-400">{getString("subscriptions_filter_help")}</p>
        {tags.length > 0 ? (
          <section>
            <h4 className="mb-1 text-xs font-semibold text-chrome-neutral-500">{getString("subscriptions_filter_tags")}</h4>
            <div className="divide-y divide-outline-soft rounded-lg border border-chrome-neutral-800 bg-surface-container-low">
              {tags.map((tag) => row({ kind: "tag", name: tag.name }))}
            </div>
          </section>
        ) : null}
        {rows.length > 0 ? (
          <section>
            <h4 className="mb-1 text-xs font-semibold text-chrome-neutral-500">{getString("subscriptions_filter_groups")}</h4>
            <div className="divide-y divide-outline-soft rounded-lg border border-chrome-neutral-800 bg-surface-container-low">
              {rows.map(({ group, depth }) => row({ kind: "group", name: group.name }, depth))}
            </div>
          </section>
        ) : null}
        <p aria-live="polite" className="text-sm text-chrome-neutral-300">
          {summary ? <span dir="auto">{summary} · </span> : null}
          <span className="tabular-nums">{channelCountLabel(kept)}</span>
        </p>
      </div>
    </InfoDialog>
  );
}
