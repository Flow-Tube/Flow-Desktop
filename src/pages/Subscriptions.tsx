import React, { useCallback, useMemo, useRef, useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ListChecks, Loader2, RefreshCw, Upload, User } from "lucide-react";
import { parseSubscriptionExport } from "../lib/api/youtube";
import { bootstrapFromSubscriptions } from "../lib/api/recommendation";
import { SETTINGS } from "../lib/settings/schema";
import { useRememberedState } from "../lib/useRememberedState";
import { useSubscriptionStore } from "../store/useSubscriptionStore";
import { useChannelShortsStore } from "../store/useChannelShortsStore";
import { useNotificationStore } from "../store/useNotificationStore";
import { useUiStore } from "../store/useUiStore";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { getString } from "../lib/i18n/index";
import { Button } from "../components/ui/Button";
import { SearchInput } from "../components/ui/SearchInput";
import { Chip } from "../components/ui/Chip";
import { SubscriptionPostsFeed } from "../components/subscriptions/SubscriptionPostsFeed";
import { ChannelSwiper } from "../components/subscriptions/ChannelSwiper";
import { ScanProgressBar } from "../components/subscriptions/ScanProgressBar";
import { FeedFailedNotice } from "../components/subscriptions/FeedFailedNotice";
import { VideoGrid } from "../components/video/VideoGrid";
import { ShortsShelf } from "../components/shelf/ShortsShelf";
import { getAvatarUrl } from "../components/subscriptions/ChannelAvatarImage";
import { GroupChips } from "../components/subscriptions/GroupChips";
import { TagChips } from "../components/subscriptions/TagChips";
import { GroupsDialog } from "../components/subscriptions/GroupsDialog";
import { LastRefreshedLine } from "../components/subscriptions/LastRefreshedLine";
import { SubscriptionsManage } from "../components/subscriptions/SubscriptionsManage";
import { selectedSubscriptionGroup, ungroupedChannelIds, UNGROUPED_GROUP_KEY } from "../lib/subscriptionGroupSelection";
import { useSubscriptionChannelDetails, useSubscriptionFeed } from "../lib/useSubscriptionFeed";
import { useBoolPref, usePreference } from "../lib/usePreference";
import { useShortsEnabled } from "../lib/useShortsContent";
import { isVideoOfChannel } from "../lib/subscriptionFeedMerge";
import { channelsByNewestUpload, sortSubscriptions } from "../lib/subscriptionSort";
import { unsubscribeWithUndo } from "../lib/subscriptionActions";
import { pinnedFirst } from "../lib/subscriptionPins";
import { useSubscriptionOrder } from "../lib/useSubscriptionOrder";
import { showsGroups, showsTags, useOrganizeMode } from "../lib/subscriptionOrganizeMode";
import { subscriptionScope } from "../lib/subscriptionScope";
import { useChannelTags } from "../lib/useChannelTags";
import { followRename, useTagFilter } from "../lib/useTagFilter";
import { useChannelWatchCountsStore } from "../store/useChannelWatchCountsStore";
import { useUnplayableVideoIds } from "../lib/useUnplayableVideoIds";
import { useFinishedShortIds, useSubscriptionsHiddenFilter } from "../lib/useWatchedFilter";
import { splitSubscriptionFeed } from "../lib/subscriptionFeedSplit";
import { uniqueVideoKeys } from "../lib/videoKeys";
import { useScrollAnchor } from "../lib/useScrollAnchor";
import { useChunkedList } from "../lib/localMedia/useChunkedList";
import type { SubscribedChannel, SubscriptionGroup } from "../store/useSubscriptionStore";
import type { VideoSummary } from "../types/video";
import { usePageRefresh } from "../lib/pageRefresh";
import { subscriptionRoute } from "../lib/youtubeUrl";

interface SubscriptionsProps {
  onPlay: (video: VideoSummary) => void;
  onAddToQueue: (video: VideoSummary) => void;
}

export const Subscriptions: React.FC<SubscriptionsProps> = ({ onPlay, onAddToQueue }) => {
  const navigate = useNavigate();
  const subscriptions = useSubscriptionStore((s) => s.subscriptions);
  const subscriptionGroups = useSubscriptionStore((s) => s.subscriptionGroups);
  const subscriptionGroupsLoaded = useSubscriptionStore((s) => s.subscriptionGroupsLoaded);
  const loadSubscriptions = useSubscriptionStore((s) => s.loadSubscriptions);
  const loadSubscriptionGroups = useSubscriptionStore((s) => s.loadSubscriptionGroups);
  const loading = useSubscriptionStore((s) => s.loading);
  const subscribe = useSubscriptionStore((s) => s.subscribe);
  const mergeSubscriptions = useSubscriptionStore((s) => s.mergeSubscriptions);
  const createSubscriptionGroup = useSubscriptionStore((s) => s.createSubscriptionGroup);
  const updateSubscriptionGroup = useSubscriptionStore((s) => s.updateSubscriptionGroup);
  const deleteSubscriptionGroup = useSubscriptionStore((s) => s.deleteSubscriptionGroup);
  const placeSubscriptionGroup = useSubscriptionStore((s) => s.placeSubscriptionGroup);
  const channelNotifications = useNotificationStore((state) => state.channelNotifications);
  const channelPrefsLoaded = useNotificationStore((state) => state.channelPrefsLoaded);
  const loadChannelPreferences = useNotificationStore((state) => state.loadChannelPreferences);
  const setChannelNotification = useNotificationStore((state) => state.setChannelNotification);
  const {
    videos,
    rssChannels,
    loading: feedLoading,
    error: feedError,
    scanProgress,
    failedChannelIds,
    lastRefreshedAt,
    refresh: refreshFeed,
    refreshChannels,
  } = useSubscriptionFeed(subscriptions);
  const failedChannelNames = useMemo(
    () =>
      failedChannelIds.map(
        (channelId) => subscriptions.find((channel) => channel.id === channelId)?.name ?? channelId,
      ),
    [failedChannelIds, subscriptions],
  );
  const channelDetails = useSubscriptionChannelDetails(subscriptions);
  const showSubscriptionVideos = useAppSettingsStore((state) => state.values[SETTINGS.SUBSCRIPTION_SHOW_VIDEOS] !== "false");
  const shortsEnabled = useShortsEnabled();
  const shortsExcludedChannels = useChannelShortsStore((state) => state.excluded);
  const shortsAllowedChannels = useChannelShortsStore((state) => state.allowed);
  const loadShortsExcluded = useChannelShortsStore((state) => state.load);
  const showSubscriptionShorts =
    useAppSettingsStore(
      (state) => state.values[SETTINGS.SUBSCRIPTION_SHOW_SHORTS] !== "false" && state.values[SETTINGS.SHORTS_SHELF_ENABLED] !== "false",
    ) && shortsEnabled;
  const finishedShorts = useFinishedShortIds();
  const showSubscriptionLive = useAppSettingsStore((state) => state.values[SETTINGS.SUBSCRIPTION_SHOW_LIVE] !== "false");
  const isHidden = useSubscriptionsHiddenFilter();
  const showCheckedCount = useAppSettingsStore((state) => state.values[SETTINGS.SUBS_SHOW_CHECKED_VIDEO_COUNT] !== "false");
  const hideUnplayable = useAppSettingsStore((state) => state.values[SETTINGS.HIDE_UNPLAYABLE_SUBSCRIPTIONS] === "true");
  const unplayableIds = useUnplayableVideoIds(hideUnplayable);
  // The search, the picked channel and Posts stay as they were when the page comes back (#912).
  const [searchQuery, setSearchQuery] = useRememberedState("subscriptions.search", "");
  const [pickedChannel, setPickedChannel] = useRememberedState<{ id: string; group: string | null } | null>("subscriptions.channel", null);
  const [savedGroupName, setSavedGroupName] = usePreference(SETTINGS.SUBS_SELECTED_GROUP);
  const selectedGroupName = savedGroupName || null;
  const setSelectedGroupName = useCallback((name: string | null) => setSavedGroupName(name ?? ""), [setSavedGroupName]);
  const organizeMode = useOrganizeMode();
  const groupsShown = showsGroups(organizeMode);
  const tagsShown = showsTags(organizeMode);
  const { tags } = useChannelTags();
  const { raw: tagFilterRaw, filter: tagFilter } = useTagFilter();
  // What a picked channel was picked within: the group chip, and with tags on, the tag filter too.
  const scopeKey = tagsShown ? `${groupsShown ? selectedGroupName ?? "" : ""}|${tagFilterRaw}` : selectedGroupName;
  // A channel unfollowed since it was picked, or picked before the side rail moved to another group, would leave an empty feed.
  const selectedChannelId =
    pickedChannel
    && pickedChannel.group === scopeKey
    && (subscriptions.length === 0 || subscriptions.some((channel) => channel.id === pickedChannel.id))
      ? pickedChannel.id
      : null;
  const [viewMode, setViewMode] = useState<"feed" | "manage">("feed");
  // A group picked in the side rail is picked for its videos.
  useEffect(() => setViewMode("feed"), [scopeKey]);
  
  const [importText, setImportText] = useState("");
  const [showImportModal, setShowImportModal] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [showGroupsModal, setShowGroupsModal] = useState(false);
  const [editingGroup, setEditingGroup] = useState<SubscriptionGroup | null>(null);

  useEffect(() => {
    loadSubscriptions();
    loadSubscriptionGroups();
    void loadShortsExcluded();
  }, [loadShortsExcluded, loadSubscriptionGroups, loadSubscriptions]);

  useEffect(() => {
    if (!channelPrefsLoaded) void loadChannelPreferences();
  }, [channelPrefsLoaded, loadChannelPreferences]);

  useEffect(() => {
    const updates: Record<string, Partial<Omit<SubscribedChannel, "id">>> = {};
    subscriptions.forEach((channel) => {
      const details = channelDetails[channel.id];
      if (!details) return;

      const avatarUrl = getAvatarUrl(details.avatarUrl);
      const nextName = details.name || channel.name;
      const nextSubscriberCountText = details.subscriberCountText || channel.subscriberCountText;
      const patch: Partial<Omit<SubscribedChannel, "id">> = {};
      if (avatarUrl && avatarUrl !== channel.avatarUrl) patch.avatarUrl = avatarUrl;
      if (nextName && nextName !== channel.name) patch.name = nextName;
      if (nextSubscriberCountText && nextSubscriberCountText !== channel.subscriberCountText) {
        patch.subscriberCountText = nextSubscriberCountText;
      }
      if (Object.keys(patch).length > 0) updates[channel.id] = patch;
    });

    if (Object.keys(updates).length > 0) void mergeSubscriptions(updates);
  }, [channelDetails, subscriptions, mergeSubscriptions]);

  useEffect(() => {
    const updates: Record<string, Partial<Omit<SubscribedChannel, "id">>> = {};
    rssChannels.forEach((rssChannel) => {
      const existing = subscriptions.find((channel) => channel.id === rssChannel.id);
      if (!existing) return;

      const avatarUrl = getAvatarUrl(rssChannel.avatarUrl);
      const nextName = rssChannel.name || existing.name;
      const patch: Partial<Omit<SubscribedChannel, "id">> = {};
      if (avatarUrl && avatarUrl !== existing.avatarUrl) patch.avatarUrl = avatarUrl;
      if (nextName && nextName !== existing.name && existing.name === "Imported Channel") {
        patch.name = nextName;
      }
      if (Object.keys(patch).length > 0) updates[existing.id] = patch;
    });

    if (Object.keys(updates).length > 0) void mergeSubscriptions(updates);
  }, [rssChannels, subscriptions, mergeSubscriptions]);

  const handleImport = async () => {
    if (!importText.trim()) return;
    setIsImporting(true);
    try {
      const parsed = await parseSubscriptionExport(importText);
      if (parsed.length > 0) {
        for (const [id, name] of parsed) {
          await subscribe(id, name);
        }
        void bootstrapFromSubscriptions(parsed.map(([, name]) => name)).catch((err) =>
          console.warn("Failed to seed topics from subscriptions", err),
        );
        setImportText("");
        setShowImportModal(false);
      } else {
        useUiStore.getState().showToast({ variant: "error", message: getString("subscriptions_import_nothing") });
      }
    } catch (e) {
      console.error("Import failed", e);
    } finally {
      setIsImporting(false);
    }
  };

  const query = searchQuery.trim().toLowerCase();

  const enrichedChannels = useMemo<SubscribedChannel[]>(() => {
    return subscriptions.map((channel) => {
      const details = channelDetails[channel.id];
      return {
        ...channel,
        name: details?.name || channel.name,
        avatarUrl: getAvatarUrl(channel.avatarUrl) || getAvatarUrl(details?.avatarUrl),
        subscriberCountText: details?.subscriberCountText || channel.subscriberCountText,
      };
    });
  }, [channelDetails, subscriptions]);

  const [ungroupedEnabled] = useBoolPref(SETTINGS.SUBS_UNGROUPED_ENABLED);
  const ungroupedIds = useMemo(
    () => ungroupedChannelIds(subscriptions.map((channel) => channel.id), subscriptionGroups),
    [subscriptionGroups, subscriptions],
  );
  // As on Android, the chip needs a group to stand beside and a channel to show.
  const showUngroupedChip = ungroupedEnabled && subscriptionGroups.length > 0 && ungroupedIds.length > 0;
  const selectedGroup = useMemo(
    () => selectedSubscriptionGroup(selectedGroupName, subscriptionGroups, showUngroupedChip ? ungroupedIds : null),
    [selectedGroupName, showUngroupedChip, subscriptionGroups, ungroupedIds],
  );
  const subscribedIds = useMemo(() => subscriptions.map((channel) => channel.id), [subscriptions]);
  const scope = useMemo(
    () => subscriptionScope({
      mode: organizeMode,
      selectedGroup,
      filter: tagFilter,
      tags,
      groups: subscriptionGroups,
      subscribedIds,
    }),
    [organizeMode, selectedGroup, subscribedIds, subscriptionGroups, tagFilter, tags],
  );
  // Beside a picked group, tags narrow that group.
  const tagScopeIds = useMemo(() => {
    if (!groupsShown || !selectedGroup) return subscribedIds;
    const inGroup = new Set(selectedGroup.channelIds);
    return subscribedIds.filter((id) => inGroup.has(id));
  }, [groupsShown, selectedGroup, subscribedIds]);
  usePageRefresh(() => {
    if (scanProgress != null || feedLoading) return;
    if (scope) void refreshChannels(scope.channelIds);
    else refreshFeed();
  });

  useEffect(() => {
    // Before the groups load, every saved name looks unknown, and before the channels load
    // none of them looks ungrouped.
    const stillLoading = !subscriptionGroupsLoaded
      || (selectedGroupName === UNGROUPED_GROUP_KEY && ungroupedEnabled && subscriptions.length === 0);
    if (!stillLoading && selectedGroupName && !selectedGroup) {
      setSelectedGroupName(null);
    }
  }, [selectedGroup, selectedGroupName, setSelectedGroupName, subscriptionGroupsLoaded, subscriptions.length, ungroupedEnabled]);

  const visibleChannels = useMemo(() => {
    if (!query) return enrichedChannels;
    return enrichedChannels.filter((channel) => channel.name.toLowerCase().includes(query));
  }, [enrichedChannels, query]);

  const feedChannels = useMemo(() => {
    if (!scope) return visibleChannels;
    const scopeChannelIds = new Set(scope.channelIds);
    return visibleChannels.filter((channel) => scopeChannelIds.has(channel.id));
  }, [scope, visibleChannels]);

  const { sortMode, setSortMode, pins, togglePin, reorderPins, manualOrder, reorderManual } = useSubscriptionOrder();
  // Posts is a view of its own beside the groups, which still pick whose posts show, as on Android.
  const [showPostsChip] = useBoolPref(SETTINGS.SUBS_POSTS_CHIP);
  const [showPosts, setShowPosts] = useRememberedState("subscriptions.posts", false);
  const postsShown = showPostsChip && showPosts;
  const newestFirst = useMemo(() => channelsByNewestUpload(videos), [videos]);
  const watchCounts = useChannelWatchCountsStore((state) => state.counts);
  // Read again each time the page opens, so videos watched since count.
  useEffect(() => {
    if (sortMode === "watched") void useChannelWatchCountsStore.getState().load();
  }, [sortMode]);
  const orderSources = useMemo(
    () => ({ newestFirst, manualOrder, watchCounts: watchCounts ?? undefined }),
    [newestFirst, manualOrder, watchCounts],
  );
  const sortedFeedChannels = useMemo(
    // The channel row puts pins first, as Android's Quick access does.
    () => pinnedFirst(sortSubscriptions(feedChannels, sortMode, orderSources), pins).channels,
    [feedChannels, sortMode, orderSources, pins],
  );
  const sortedManageChannels = useMemo(
    () => sortSubscriptions(visibleChannels, sortMode, orderSources),
    [visibleChannels, sortMode, orderSources],
  );

  const channelsWithNewVideos = useMemo(() => {
    return new Set(
      videos
        .map((video) => video.channelId)
        .filter((channelId): channelId is string => Boolean(channelId)),
    );
  }, [videos]);

  const filteredVideos = useMemo(() => {
    return videos.filter((video) => {
      if (isHidden(video) || unplayableIds.has(video.id)) return false;

      const matchesSearch = !query
        || video.title.toLowerCase().includes(query)
        || video.channelName.toLowerCase().includes(query);
      const matchesChannel = !selectedChannelId || isVideoOfChannel(video, selectedChannelId);
      const matchesGroup = !scope
        || scope.channelIds.some((channelId) => isVideoOfChannel(video, channelId));

      return matchesSearch && matchesChannel && matchesGroup;
    });
  }, [isHidden, query, selectedChannelId, scope, unplayableIds, videos]);


  const { shortsForShelf, regularVideos } = useMemo(
    () =>
      splitSubscriptionFeed(filteredVideos, {
        showShorts: showSubscriptionShorts,
        showLive: showSubscriptionLive,
        showVideos: showSubscriptionVideos,
        excludedShortChannels: shortsExcludedChannels,
        allowedShortChannels: shortsEnabled ? undefined : shortsAllowedChannels,
        finishedShorts,
      }),
    [filteredVideos, finishedShorts, shortsAllowedChannels, shortsEnabled, shortsExcludedChannels, showSubscriptionLive, showSubscriptionShorts, showSubscriptionVideos],
  );

  // The feed can hold 1500 uploads. Mounting them all at once froze the page for as long as
  // that took, so it opens on the first of them and grows as the last one shown comes near.
  const { count: shownCount, onLastVisible } = useChunkedList(
    `${scopeKey ?? ""}|${selectedChannelId ?? ""}|${query}`,
    regularVideos.length,
    "subscriptions",
  );
  const shownVideos = useMemo(() => regularVideos.slice(0, shownCount), [regularVideos, shownCount]);
  const videoKeys = useMemo(() => uniqueVideoKeys(shownVideos), [shownVideos]);
  const getVideoKey = useCallback((video: VideoSummary, index: number) => videoKeys[index] ?? `${video.id}-${index}`, [videoKeys]);
  const pageRef = useRef<HTMLDivElement>(null);
  // Everything that can grow or shrink above the card being read.
  useScrollAnchor(pageRef, [
    shownVideos,
    shortsForShelf.length > 0,
    scanProgress != null,
    failedChannelNames.length,
    lastRefreshedAt != null,
    feedLoading,
    feedError,
  ]);

  const handleSelectChannel = (channel: SubscribedChannel) => {
    setPickedChannel(channel.id === selectedChannelId ? null : { id: channel.id, group: scopeKey });
    setViewMode("feed");
  };

  const postsChipElement = showPostsChip ? (
    <Chip active={showPosts} onClick={() => setShowPosts((on) => !on)}>
      {getString("channel_tab_posts")}
    </Chip>
  ) : null;

  const handleGroupChange = (name: string | null) => {
    setSelectedGroupName(name);
    setPickedChannel(null);
  };

  return (
    <div ref={pageRef} className="flex-grow overflow-y-auto px-6 py-6 md:px-8">
      <div className="space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">
            {getString("top_bar_subscriptions_title")}
          </h1>

          <div className="flex w-full flex-col gap-3 sm:flex-row lg:w-auto lg:items-center">
            <SearchInput
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={getString("subscriptions_search_placeholder")}
              containerClassName="w-full sm:w-72"
            />
            <div className="flex gap-2">
              <Button
                variant="tonal"
                onClick={() => setShowImportModal(true)}
                className="shrink-0"
              >
                <Upload size={16} />
                {getString("subscriptions_import_button")}
              </Button>
              {viewMode === "feed" && (
                <Button
                  variant="tonal"
                  disabled={scanProgress != null || feedLoading}
                  onClick={() => {
                    if (scope) void refreshChannels(scope.channelIds);
                    else refreshFeed();
                  }}
                  className="shrink-0"
                >
                  <RefreshCw size={16} className={scanProgress ? "animate-spin" : undefined} />
                  {getString("refresh")}
                </Button>
              )}
              <Button
                variant="tonal"
                onClick={() => setViewMode((mode) => mode === "feed" ? "manage" : "feed")}
                className="shrink-0"
              >
                <ListChecks size={16} />
                {viewMode === "feed"
                  ? getString("subscriptions_manage_button")
                  : getString("subscriptions_latest_button")}
              </Button>
            </div>
          </div>
        </div>

        {loading && subscriptions.length === 0 ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="animate-spin text-[var(--color-primary)]" size={28} />
          </div>
        ) : (
          <>
            {viewMode === "feed" ? (
              <ChannelSwiper
                channels={sortedFeedChannels}
                selectedChannelId={selectedChannelId}
                channelsWithNewVideos={channelsWithNewVideos}
                onSelectChannel={handleSelectChannel}
              />
            ) : null}

            {viewMode === "feed" ? (
              <>
                {groupsShown ? (
                  <GroupChips
                    groups={subscriptionGroups}
                    selected={selectedGroupName}
                    showUngrouped={showUngroupedChip}
                    onSelect={handleGroupChange}
                    onManage={() => setShowGroupsModal(true)}
                    leading={postsChipElement}
                  />
                ) : null}
                {tagsShown ? (
                  <TagChips
                    channels={enrichedChannels}
                    besideGroups={groupsShown}
                    groups={groupsShown ? subscriptionGroups : []}
                    scopeIds={tagScopeIds}
                    leading={groupsShown ? null : postsChipElement}
                    onChange={() => setPickedChannel(null)}
                  />
                ) : null}

                {postsShown ? (
                  <section className="pt-4">
                    <SubscriptionPostsFeed channels={feedChannels} feed={videos} />
                  </section>
                ) : (
                <>
                {scanProgress ? <ScanProgressBar progress={scanProgress} /> : null}
                {!feedLoading && (
                  <FeedFailedNotice names={failedChannelNames} onRetry={refreshFeed} retrying={scanProgress != null} />
                )}

                <section className="pt-2">
                  <h2 className={`${lastRefreshedAt ? "mb-1" : "mb-4"} text-xl font-semibold text-chrome-neutral-100`}>
                    {getString("subscriptions_latest_header")}
                  </h2>
                  {lastRefreshedAt ? (
                    <LastRefreshedLine
                      refreshedAt={lastRefreshedAt}
                      checkedCount={videos.length}
                      showCount={showCheckedCount}
                    />
                  ) : null}

                  {feedError ? (
                    <div className="rounded-2xl surface-panel p-6 text-sm text-chrome-neutral-300">
                      {getString("subscriptions_feed_error")}
                    </div>
                  ) : feedLoading ? (
                    <VideoGrid loading={true} skeletonCount={10} onPlay={onPlay} />
                  ) : shortsForShelf.length > 0 || regularVideos.length > 0 ? (
                    <>
                      {shortsForShelf.length > 0 && (
                        <ShortsShelf
                          title={getString("shorts")}
                          shorts={shortsForShelf}
                          onPlay={onPlay}
                          allowWhenDisabled={!shortsEnabled && shortsAllowedChannels.size > 0}
                        />
                      )}
                      <VideoGrid
                        videos={shownVideos}
                        onPlay={onPlay}
                        onAddToQueue={onAddToQueue}
                        getVideoKey={getVideoKey}
                        onLastVisibleIndex={onLastVisible}
                        scrollAnchors
                      />
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-chrome-neutral-800 bg-surface-container-low p-10 text-center">
                      <User className="mb-3 text-chrome-neutral-600" size={36} />
                      <h3 className="text-base font-medium text-chrome-neutral-200">
                        {getString("subscriptions_empty_latest")}
                      </h3>
                      <p className="mt-1 max-w-md text-sm text-chrome-neutral-400">
                        {getString("subscriptions_empty_latest_body")}
                      </p>
                    </div>
                  )}
                </section>
                </>
                )}
              </>
            ) : (
              <SubscriptionsManage
                channels={sortedManageChannels}
                channelDetails={channelDetails}
                sortMode={sortMode}
                onSortChange={setSortMode}
                pins={pins}
                onTogglePin={togglePin}
                onReorderPins={reorderPins}
                onReorderManual={reorderManual}
                channelNotifications={channelNotifications}
                onSetNotification={setChannelNotification}
                onOpenChannel={(channel) => navigate(subscriptionRoute(channel))}
                onUnsubscribe={(channelId) => void unsubscribeWithUndo(channelId)}
              />
            )}
          </>
        )}
      </div>

      {showGroupsModal && (
        <GroupsDialog
          groups={subscriptionGroups}
          channels={enrichedChannels}
          editingGroup={editingGroup}
          onEdit={setEditingGroup}
          onClose={() => {
            setShowGroupsModal(false);
            setEditingGroup(null);
          }}
          onCreate={createSubscriptionGroup}
          onUpdate={async (oldName, name, channelIds, parent) => {
            await updateSubscriptionGroup(oldName, name, channelIds, parent);
            if (selectedGroupName === oldName && name.trim()) setSelectedGroupName(name.trim());
            if (oldName !== name.trim() && name.trim()) followRename("group", oldName, name.trim());
          }}
          onDelete={(name) => {
            deleteSubscriptionGroup(name);
            followRename("group", name, null);
            if (selectedGroupName === name) {
              setSelectedGroupName(null);
            }
          }}
          onPlace={placeSubscriptionGroup}
        />
      )}

      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-chrome-black/70 p-4">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-outline-soft bg-surface-container p-6">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-semibold text-chrome-neutral-100">
                <Upload size={18} className="text-[var(--color-primary)]" />
                {getString("subscriptions_import_title")}
              </h3>
              <Button variant="ghost" size="sm" onClick={() => setShowImportModal(false)}>
                {getString("close")}
              </Button>
            </div>

            <p className="text-sm text-chrome-neutral-400">
              {getString("subscriptions_import_body")}
            </p>

            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={getString("subscriptions_import_placeholder")}
              rows={8}
              className="w-full resize-none rounded-lg border border-chrome-neutral-800 bg-surface-container-low p-4 font-mono text-xs text-chrome-neutral-300 outline-none transition-colors duration-200 ease-out placeholder:text-chrome-neutral-600 focus:border-chrome-neutral-700"
            />

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button variant="ghost" onClick={() => setShowImportModal(false)}>
                {getString("cancel")}
              </Button>
              <Button onClick={handleImport} disabled={isImporting || !importText.trim()}>
                {isImporting ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    {getString("subscriptions_import_parsing")}
                  </>
                ) : (
                  <>
                    <Upload size={14} />
                    {getString("subscriptions_import_parse")}
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Subscriptions;
