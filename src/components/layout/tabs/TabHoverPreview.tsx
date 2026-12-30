import { useState, type RefObject } from 'react';
import { createPath } from 'react-router-dom';
import { usePlayerStore } from '../../../store/usePlayerStore';
import { useTabsStore } from '../../../store/useTabsStore';
import { currentEntry, type TabHistory } from '../../../lib/tabs/tabHistory';
import { tabIconFor } from '../../../lib/tabs/tabPage';
import { useHoveredTab } from '../../../lib/tabs/useHoveredTab';
import { useTabSnapshotStore } from '../../../store/useTabSnapshotStore';
import { useProxiedImageUrl } from '../../../lib/useProxiedImageUrl';
import { HoverCard } from '../../ui/HoverCard';
import { TabIconView, tabVideoThumbnail, useTabLabel } from './TabRow';

function TabCard({ tab, anchor }: { tab: TabHistory; anchor: DOMRect }) {
  const icon = tabIconFor(currentEntry(tab).pathname);
  const videoId = icon.kind === 'video' ? icon.videoId : null;
  const label = useTabLabel(tab);
  const path = createPath(currentEntry(tab));
  const snapshot = useTabSnapshotStore((s) => (s.pages[tab.id]?.path === path ? s.pages[tab.id]?.url : undefined));
  // A tab opened in the background has not drawn its page yet; its video's thumbnail stands in.
  const thumbnail = useProxiedImageUrl(videoId && !snapshot ? tabVideoThumbnail(videoId) : undefined);
  const [failed, setFailed] = useState(false);
  const parked = useTabsStore((s) => s.parked[tab.id]);
  const playingChannel = usePlayerStore((s) => (videoId && s.currentVideo?.id === videoId ? s.currentVideo.channelName : null));
  const channel = playingChannel ?? (parked?.videoId === videoId ? parked?.queue[parked.currentIndex]?.channelName : null);
  return (
    <HoverCard
      anchor={anchor}
      image={snapshot ?? (failed ? undefined : thumbnail)}
      onImageError={() => setFailed(true)}
      icon={<TabIconView icon={icon} />}
      title={label}
      subtitle={channel}
    />
  );
}

/** The full title and a picture of the page of the tab in `bar` the pointer rests on (#1189). */
export function TabHoverPreview({ bar }: { bar: RefObject<HTMLElement | null> }) {
  const hovered = useHoveredTab(bar);
  const tab = useTabsStore((s) => (hovered ? s.tabs.find((entry) => entry.id === hovered.id) : undefined));
  if (!hovered || !tab) return null;
  return <TabCard key={`${tab.id}:${currentEntry(tab).key}`} tab={tab} anchor={hovered.anchor} />;
}
