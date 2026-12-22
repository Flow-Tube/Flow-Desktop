import { useState, type ReactNode } from "react";
import { ListFilter, Pencil, SlidersHorizontal } from "lucide-react";

import { addsToSelection } from "../../lib/clickIntent";
import { getString } from "../../lib/i18n/index";
import { IS_MACOS_RUNTIME } from "../../lib/platform";
import { feedOfFilter } from "../../lib/subscriptionSavedFeeds";
import { EMPTY_FILTER, filterTerms, isEmptyFilter, roleOf } from "../../lib/subscriptionTagFilter";
import { filterSummary } from "../../lib/tagFilterSummary";
import { useChannelTags } from "../../lib/useChannelTags";
import { useSavedFeeds } from "../../lib/useSavedFeeds";
import { useTagFilter } from "../../lib/useTagFilter";
import type { SubscribedChannel, SubscriptionGroup } from "../../store/useSubscriptionStore";
import { CategoryChips } from "../layout/CategoryChips";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { TagFilterDialog } from "./TagFilterDialog";
import { TagsDialog } from "./TagsDialog";

interface TagChipsProps {
  /** Every followed channel, to tick into tags. */
  channels: SubscribedChannel[];
  /** Beside the groups, the row narrows the picked group and its first chip says so. */
  besideGroups: boolean;
  /** The groups a filter can also ask about; empty with groups hidden. */
  groups: SubscriptionGroup[];
  /** The channels the filter picks from, to count what it keeps. */
  scopeIds: string[];
  leading: ReactNode;
  /** Called when a chip changes what the feed shows. */
  onChange: () => void;
}

/** A chip per tag: a click shows only that tag's channels, Ctrl- or Cmd-click adds it to the ones shown. */
export function TagChips({ channels, besideGroups, groups, scopeIds, leading, onChange }: TagChipsProps) {
  const { tags, save, remove, move } = useChannelTags();
  const { filter, setFilter, pickOnly, toggleAny } = useTagFilter();
  const savedFeeds = useSavedFeeds();
  const activeFeed = feedOfFilter(savedFeeds.feeds, filter);
  const [managing, setManaging] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const termCount = filterTerms(filter).length;
  const hint = getString("subscriptions_tags_multi_hint", IS_MACOS_RUNTIME ? "⌘" : "Ctrl");

  return (
    <div className={besideGroups ? "border-b border-outline-soft" : "border-y border-outline-soft"}>
      <div className="flex items-center gap-3">
        <CategoryChips
          categories={[]}
          leading={
            <>
              {leading}
              <Chip
                active={isEmptyFilter(filter)}
                onClick={() => {
                  setFilter(EMPTY_FILTER);
                  onChange();
                }}
              >
                {getString(besideGroups ? "subscriptions_tags_all" : "subscriptions_group_all")}
              </Chip>
              {tags.map(({ name }) => {
                const term = { kind: "tag" as const, name };
                const role = roleOf(filter, term);
                return (
                  <Chip
                    key={name}
                    dir="auto"
                    title={hint}
                    aria-pressed={role !== null}
                    active={role === "any" || role === "all"}
                    className={role === "none" ? "line-through" : ""}
                    onClick={(event) => {
                      if (addsToSelection(event)) toggleAny(term);
                      else pickOnly(term);
                      onChange();
                    }}
                  >
                    {name}
                  </Chip>
                );
              })}
              {savedFeeds.feeds.map((feed) => (
                <Chip
                  key={`feed:${feed.name}`}
                  dir="auto"
                  aria-pressed={activeFeed === feed}
                  active={activeFeed === feed}
                  className="gap-1.5"
                  onClick={() => {
                    setFilter(activeFeed === feed ? EMPTY_FILTER : feed.filter);
                    onChange();
                  }}
                >
                  <ListFilter size={14} className="shrink-0" />
                  {feed.name}
                </Chip>
              ))}
            </>
          }
          sticky={false}
          className="min-w-0 flex-1"
        />
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0"
          title={filterSummary(filter) || undefined}
          aria-pressed={termCount > 0}
          onClick={() => setFiltering(true)}
        >
          <SlidersHorizontal size={15} />
          <span className="tabular-nums">{termCount > 0 ? getString("subscriptions_filter_count", termCount) : getString("subscriptions_filter")}</span>
        </Button>
        <Button variant="ghost" size="sm" className="me-1 shrink-0" onClick={() => setManaging(true)}>
          <Pencil size={15} />
          {getString("subscriptions_tags_manage")}
        </Button>
      </div>
      {filtering ? (
        <TagFilterDialog
          filter={filter}
          tags={tags}
          groups={groups}
          scopeIds={scopeIds}
          feeds={savedFeeds.feeds}
          onSaveFeed={savedFeeds.save}
          onApply={(next) => {
            setFilter(next);
            onChange();
          }}
          onClose={() => setFiltering(false)}
        />
      ) : null}
      {managing ? (
        <TagsDialog
          tags={tags}
          channels={channels}
          feeds={savedFeeds.feeds}
          onClose={() => setManaging(false)}
          onSave={save}
          onDelete={(name) => void remove(name)}
          onMove={move}
          onDeleteFeed={savedFeeds.remove}
          onMoveFeed={savedFeeds.move}
          onTogglePinnedFeed={savedFeeds.togglePinned}
        />
      ) : null}
    </div>
  );
}
