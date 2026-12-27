import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { useFeedHiddenFilter } from "../store/useFeedActionsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { getString } from "../lib/i18n/index";
import { SETTINGS } from "../lib/settings/schema";
import { useHomeFeed } from "../lib/useHomeFeed";
import { playContinueWatching } from "../lib/playContinueWatching";
import { useContinueWatching } from "../lib/useContinueWatching";
import { useFeedVisibilityFilter } from "../lib/useWatchedFilter";
import { useGridStyle } from "../lib/useGridColumns";
import {
  ALL_CHIP,
  LIVE_CHIP,
  MIXES_CHIP,
  NEW_TO_YOU_CHIP,
  RECENT_CHIP,
  WATCHED_CHIP,
  interestChipKey,
  interestChipLabel,
  useHomeChips,
  visibleHomeMixes,
  visibleChipKeys,
} from "../lib/useHomeChips";
import { homeOriginLabel, homeReasonLine } from "../lib/homeOrigin";
import { HOME_RESELECTED_EVENT, homeReselectAction } from "../lib/homeReselect";
import { useScrollContainer, useScrollPageToTop } from "../lib/useScrollContainer";
import { PAGE_SCROLL_SCOPE, savedPlace } from "../lib/tabs/usePageScrollMemory";
import { useScrollAnchor } from "../lib/useScrollAnchor";
import type { HomeMix } from "../lib/api/homeFeed";
import type { VideoSummary } from "../types/video";
import { VideoGrid } from "../components/video/VideoGrid";
import { VideoShelf } from "../components/shelf/VideoShelf";
import { ShortsShelf } from "../components/shelf/ShortsShelf";
import { ShelfActionButton } from "../components/ui/ShelfActionButton";
import { useHomeShortsShelf } from "../lib/useHomeShortsShelf";
import { useShortsEnabled } from "../lib/useShortsContent";
import { HomeFeedFooter } from "../components/home/HomeFeedFooter";
import { HomeFeedMessage } from "../components/home/HomeFeedMessage";
import { HomeFeedButton } from "../components/home/HomeFeedButton";
import { HomeChipRow } from "../components/home/HomeChipRow";
import { PinnedBar } from "../components/layout/PinnedBar";
import { HomeMixCard } from "../components/home/HomeMixCard";
import { usePageRefresh } from "../lib/pageRefresh";
import { useBackOnline } from "../lib/useBackOnline";
import { HomeOfflineDownloads } from "../components/home/HomeOfflineDownloads";
import { screenErrorCopy, type LoadErrorCopy } from "../lib/loadErrorCopy";

interface HomeProps {
  onPlay: (video: VideoSummary) => void;
  onAddToQueue: (video: VideoSummary) => void;
}

// A card keeps its place in the tree when one before it is hidden, instead of every card after
// it being mounted again.
const videoIdKey = (video: VideoSummary) => video.id;

const FEED_ERROR_COPY: LoadErrorCopy = { title: "home_feed_error_title", hint: "home_feed_error_body" };
const CHIP_ERROR_COPY: LoadErrorCopy = { title: "home_chip_error_title", hint: "home_chip_error_body" };

/** Home: the backend builds the feed (services/home_feed); this page lays it out. */
export const Home: React.FC<HomeProps> = ({ onPlay, onAddToQueue }) => {
  const homeFeedEnabled = useAppSettingsStore((state) => state.values[SETTINGS.HOME_FEED_ENABLED] !== "false");
  const continueWatchingEnabled = useAppSettingsStore(
    (state) => state.values[SETTINGS.CONTINUE_WATCHING_ENABLED] !== "false",
  );
  const isHidden = useFeedVisibilityFilter("home");
  const isHiddenFromRewatch = useFeedHiddenFilter({ hideWatched: false });
  const refreshOnReselect = useAppSettingsStore(
    (state) => state.values[SETTINGS.REFRESH_HOME_ON_RESELECT] !== "false",
  );
  const navigate = useNavigate();
  const setQueue = usePlayerStore((state) => state.setQueue);
  const scrollContainer = useScrollContainer();
  const location = useLocation();
  const navigationType = useNavigationType();
  // Coming back to a card down the page: that feed stays, however old, up to eight hours (#912).
  const [returnsDownThePage] = useState(() => savedPlace(PAGE_SCROLL_SCOPE, location, navigationType).top > 0);
  const { snapshot, failed, refresh, retryMore, reportViewport } = useHomeFeed(homeFeedEnabled, returnsDownThePage);
  const continueWatching = useContinueWatching(continueWatchingEnabled);
  const resume = useCallback(
    async (video: VideoSummary) => {
      if (await playContinueWatching(video)) navigate(`/watch/${video.id}`);
    },
    [navigate],
  );
  const chips = useHomeChips(homeFeedEnabled);
  const chipOptions = useMemo(() => {
    const labels = new Map([
      [ALL_CHIP, getString("home_chip_all")],
      ...chips.chips.interests.map((chip): [string, string] => [interestChipKey(chip), interestChipLabel(chip)]),
      [NEW_TO_YOU_CHIP, getString("home_chip_new_to_you")],
      [RECENT_CHIP, getString("home_chip_recently_uploaded")],
      [MIXES_CHIP, getString("home_chip_mixes")],
      [LIVE_CHIP, getString("home_chip_live")],
      [WATCHED_CHIP, getString("home_chip_watched")],
    ]);
    return visibleChipKeys(chips.chips, chips.selected).map((key) => ({ key, label: labels.get(key) ?? key }));
  }, [chips.chips, chips.selected]);
  // The Watched chip exists to show what was watched, whatever "Hide watched videos" says.
  const chipHidden = chips.selected === WATCHED_CHIP ? isHiddenFromRewatch : isHidden;
  const chipVideos = useMemo(
    () => (chips.feed?.status === "ready" ? chips.feed.cards.filter((card) => !chipHidden(card)) : []),
    [chips.feed, chipHidden],
  );
  const chipMixes = useMemo(
    () => (chips.feed?.status === "ready" ? visibleHomeMixes(chips.feed.mixes, isHiddenFromRewatch) : []),
    [chips.feed, isHiddenFromRewatch],
  );
  const playMix = useCallback(
    (mix: HomeMix) => {
      setQueue(mix.videos, 0);
      navigate(`/watch/${mix.seed.id}`);
    },
    [setQueue, navigate],
  );
  const [refreshing, setRefreshing] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [backOnline, setBackOnline] = useState(false);
  const gridStyle = useGridStyle();

  const handleRefresh = useCallback(() => {
    setBackOnline(false);
    setRefreshing(true);
    setRefreshCount((count) => count + 1);
    void refresh().finally(() => setRefreshing(false));
  }, [refresh]);
  usePageRefresh(handleRefresh);

  const { feed: chipFeed, reload: reloadChip, selected: selectedChip, select: selectChip } = chips;
  // The category bar stays pinned (#1072), so another category would otherwise open wherever this
  // one was scrolled to.
  const scrollPageToTop = useScrollPageToTop();
  const pickChip = useCallback(
    (key: string) => {
      if (key !== selectedChip) scrollPageToTop();
      selectChip(key);
    },
    [selectedChip, selectChip, scrollPageToTop],
  );
  useEffect(() => {
    const handleReselected = () => {
      const scroller = scrollContainer?.current;
      const action = homeReselectAction(scroller?.scrollTop ?? 0, refreshOnReselect);
      if (action === "scroll") scroller?.scrollTo({ top: 0 });
      else if (action === "refresh") {
        if (chipFeed) reloadChip();
        else handleRefresh();
      }
    };
    window.addEventListener(HOME_RESELECTED_EVENT, handleReselected);
    return () => window.removeEventListener(HOME_RESELECTED_EVENT, handleReselected);
  }, [scrollContainer, refreshOnReselect, chipFeed, reloadChip, handleRefresh]);

  // Cards the viewer hid leave at once; the backend drops them from its next pages too.
  const visibleVideos = useMemo(() => snapshot.cards.filter((card) => !isHidden(card)), [snapshot.cards, isHidden]);
  // Nothing on screen to keep, so a failed Home and a failed chip load again by themselves.
  const homeFailedEmpty = homeFeedEnabled && visibleVideos.length === 0 && (failed || Boolean(snapshot.error));
  useBackOnline(handleRefresh, !chipFeed && homeFailedEmpty && !snapshot.loading);
  useBackOnline(reloadChip, chipFeed?.status === "failed");
  // Cards on screen stay put when the connection returns, since the viewer may be reading
  // them. The backend keeps saved cards without an error when a fresh load can't reach
  // YouTube, so any reconnect offers the refresh, and a failed next page loads by itself.
  const homeShowsCards = homeFeedEnabled && !chipFeed && visibleVideos.length > 0;
  useBackOnline(() => setBackOnline(true), homeShowsCards);
  useBackOnline(retryMore, homeShowsCards && snapshot.loadMoreFailed);
  const showBackOnline = backOnline && homeShowsCards;
  const feedIndex = useMemo(
    () => new Map(snapshot.cards.map((card, index) => [card.id, index])),
    [snapshot.cards],
  );
  const handleLastVisible = useCallback(
    (index: number) => {
      const id = visibleVideos[index]?.id;
      const position = id === undefined ? undefined : feedIndex.get(id);
      if (position !== undefined) reportViewport(position);
    },
    [visibleVideos, feedIndex, reportViewport],
  );
  const reasonOf = useCallback(
    (video: VideoSummary) => {
      const origin = snapshot.origins[video.id];
      return origin ? homeOriginLabel(origin) : undefined;
    },
    [snapshot.origins],
  );
  const reasonLineOf = useCallback(
    (video: VideoSummary) => homeReasonLine(snapshot.origins[video.id]),
    [snapshot.origins],
  );

  const homeShortsEnabled = useAppSettingsStore(
    (state) => state.values[SETTINGS.HOME_SHORTS_SHELF_ENABLED] !== "false",
  );
  const shortsShelvesEnabled = useAppSettingsStore((state) => state.values[SETTINGS.SHORTS_SHELF_ENABLED] !== "false");
  const shortsEnabled = useShortsEnabled();
  const homeShorts = useHomeShortsShelf(
    homeFeedEnabled && homeShortsEnabled && shortsShelvesEnabled && shortsEnabled,
    refreshCount,
  );
  const shelfVideos = useMemo(
    () => continueWatching.videos.filter((video) => !isHidden(video)),
    [continueWatching.videos, isHidden],
  );
  const homeShelves = useMemo(
    () =>
      shelfVideos.length === 0 && homeShorts.length === 0 ? null : (
      <>
        {shelfVideos.length > 0 && (
          <VideoShelf
            title={getString("continue_watching_shelf_title")}
            action={<ShelfActionButton label={getString("library_view_all")} onClick={() => navigate("/history")} />}
            videos={shelfVideos}
            onPlay={resume}
            onAddToQueue={onAddToQueue}
            onRemoveFromContinueWatching={continueWatching.hide}
            variant="continue"
          />
        )}
        <ShortsShelf title={getString("search_section_shorts")} shorts={homeShorts} onPlay={onPlay} />
      </>
    ),
    [shelfVideos, homeShorts, resume, onPlay, onAddToQueue, continueWatching.hide, navigate],
  );

  const pageRef = useRef<HTMLDivElement>(null);
  // The shelves load on their own timing and sit among the cards; WebKit has no scroll anchoring
  // of its own, so without this they push the card being read down the page (#912).
  useScrollAnchor(pageRef, [homeShelves, visibleVideos, chipVideos, showBackOnline]);

  const refreshButton = (
    <HomeFeedButton onClick={handleRefresh} disabled={refreshing || snapshot.loading}>
      <RefreshCw size={16} className={refreshing || snapshot.loading ? "animate-spin" : undefined} />
      {getString("refresh")}
    </HomeFeedButton>
  );

  let body: React.ReactNode;
  if (homeFeedEnabled && chips.feed) {
    const retryButton = (
      <HomeFeedButton onClick={chips.reload}>
        <RefreshCw size={16} />
        {getString("retry")}
      </HomeFeedButton>
    );
    if (chips.feed.status === "loading") {
      body = <VideoGrid loading onPlay={onPlay} />;
    } else if (chips.feed.status === "failed") {
      const copy = screenErrorCopy(chips.feed.error, CHIP_ERROR_COPY);
      body = <HomeFeedMessage title={getString(copy.title)} body={getString(copy.hint)} action={retryButton} />;
    } else if (chipMixes.length > 0) {
      body = (
        <div className="flow-grid gap-y-8 pb-8" style={gridStyle}>
          {chipMixes.map((mix) => (
            <HomeMixCard key={mix.seed.id} mix={mix} onPlay={playMix} />
          ))}
        </div>
      );
    } else if (chipVideos.length === 0) {
      body = (
        <HomeFeedMessage
          title={getString("home_chip_empty_title")}
          body={getString("home_chip_empty_body")}
          action={retryButton}
        />
      );
    } else {
      body = (
        <VideoGrid
          videos={chipVideos}
          onPlay={onPlay}
          onAddToQueue={onAddToQueue}
          trackImpressions
          scrollAnchors
        />
      );
    }
  } else if (!homeFeedEnabled) {
    body = <HomeFeedMessage title={getString("home_feed_disabled_title")} body={getString("home_feed_disabled_body")} />;
  } else if (visibleVideos.length === 0 && snapshot.loading) {
    body = <VideoGrid loading onPlay={onPlay} />;
  } else if (homeFailedEmpty) {
    const copy = screenErrorCopy(snapshot.error, FEED_ERROR_COPY);
    body = (
      <div className="flex flex-col gap-8">
        <HomeFeedMessage title={getString(copy.title)} body={getString(copy.hint)} action={refreshButton} />
        <HomeOfflineDownloads onPlay={onPlay} />
      </div>
    );
  } else if (visibleVideos.length === 0) {
    body = (
      <HomeFeedMessage
        title={getString("home_feed_empty_title")}
        body={getString("home_feed_empty_body")}
        action={refreshButton}
      />
    );
  } else {
    body = (
      <>
        {showBackOnline && (
          <div className="flex justify-center">
            <HomeFeedButton onClick={handleRefresh}>
              <RefreshCw size={16} />
              {getString("home_back_online_refresh")}
            </HomeFeedButton>
          </div>
        )}
        <VideoGrid
          videos={visibleVideos}
          onPlay={onPlay}
          onAddToQueue={onAddToQueue}
          insertNode={homeShelves}
          trackImpressions
          getReason={reasonOf}
          getReasonLine={reasonLineOf}
          getVideoKey={videoIdKey}
          onLastVisibleIndex={handleLastVisible}
          scrollAnchors
        />
        <HomeFeedFooter
          hasMore={snapshot.hasMore}
          loadingMore={snapshot.loadingMore}
          loadMoreFailed={snapshot.loadMoreFailed}
          refreshing={refreshing || snapshot.loading}
          onRefresh={handleRefresh}
          onRetry={retryMore}
        />
      </>
    );
  }

  // `<main>` above owns the scroll; an auto-height block here would only add a painted layer.
  return (
    <div ref={pageRef} className="flex-1 space-y-6 px-8 py-6">
      {homeFeedEnabled && (
        <PinnedBar className="-mx-8 -mt-3 mb-3 px-8 py-3">
          <HomeChipRow chips={chipOptions} selected={chips.selected} onSelect={pickChip} />
        </PinnedBar>
      )}
      {body}
    </div>
  );
};

export default Home;
