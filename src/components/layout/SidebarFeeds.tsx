import { ListFilter } from 'lucide-react';
import { useLocation } from 'react-router-dom';

import { openInNewTab } from '../../lib/openTarget';
import { SETTINGS } from '../../lib/settings/schema';
import { showsTags, useOrganizeMode } from '../../lib/subscriptionOrganizeMode';
import { feedOfFilter, type SavedFeed } from '../../lib/subscriptionSavedFeeds';
import { usePreference } from '../../lib/usePreference';
import { useSavedFeeds } from '../../lib/useSavedFeeds';
import { useTagFilter } from '../../lib/useTagFilter';
import { SidebarItem } from '../ui/SidebarItem';

/** The saved feeds the viewer showed in the side rail. Picking one opens it on the Subscriptions page. */
export function SidebarFeeds({ closeOverlay }: { closeOverlay?: () => void }) {
  const tagsShown = showsTags(useOrganizeMode());
  const { feeds } = useSavedFeeds();
  const { filter, setFilter } = useTagFilter();
  const [, setSelectedGroup] = usePreference(SETTINGS.SUBS_SELECTED_GROUP);
  const onSubscriptions = useLocation().pathname === '/subscriptions';
  const pinned = feeds.filter((feed) => feed.pinned);
  if (!tagsShown || pinned.length === 0) return null;

  const active = onSubscriptions ? feedOfFilter(feeds, filter) : null;
  // A feed says on its own whose videos it shows, so it is not narrowed by a picked group.
  const pick = (feed: SavedFeed) => {
    setFilter(feed.filter);
    setSelectedGroup('');
  };

  return (
    <nav className="mb-1.5 mt-1 flex flex-col gap-1.5">
      {pinned.map((feed) => (
        <SidebarItem
          key={feed.name}
          to="/subscriptions"
          icon={<ListFilter className="h-5 w-5 shrink-0" />}
          label={feed.name}
          isActive={active?.name === feed.name}
          onClick={() => {
            pick(feed);
            closeOverlay?.();
          }}
          onOpenInNewTab={(to, title) => {
            pick(feed);
            return openInNewTab(to, title);
          }}
        />
      ))}
    </nav>
  );
}
