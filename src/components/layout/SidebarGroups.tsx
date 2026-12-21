import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Folder, FolderOpen } from 'lucide-react';
import { useLocation } from 'react-router-dom';

import { getString } from '../../lib/i18n/index';
import { openInNewTab } from '../../lib/openTarget';
import { SETTINGS } from '../../lib/settings/schema';
import { railRows } from '../../lib/subscriptionGroupTree';
import { usePreference } from '../../lib/usePreference';
import { useSubscriptionAvatarHydration } from '../../lib/useSubscriptionAvatarHydration';
import { useSubscriptionStore, type SubscribedChannel } from '../../store/useSubscriptionStore';
import { useUiStore } from '../../store/useUiStore';
import { GroupToggle } from '../subscriptions/GroupToggle';
import { SidebarItem } from '../ui/SidebarItem';
import { SidebarChannelItem } from './SidebarChannelItem';

const INDENTS = ['', 'ps-3', 'ps-6', 'ps-9', 'ps-12'] as const;
const indent = (depth: number) => INDENTS[Math.min(depth, INDENTS.length - 1)];
const GROUP_CHANNEL_LIMIT = 7;

/**
 * The viewer's subscription groups in the side rail, each opening to its subgroups and channels.
 * Picking a group shows it on the Subscriptions page.
 */
export function SidebarGroups({
  channels,
  pinnedCount,
  closeOverlay,
}: {
  /** Every followed channel in the rail's order, pins first. */
  channels: SubscribedChannel[];
  pinnedCount: number;
  closeOverlay?: () => void;
}) {
  const groups = useSubscriptionStore((state) => state.subscriptionGroups);
  const loaded = useSubscriptionStore((state) => state.subscriptionGroupsLoaded);
  const loadGroups = useSubscriptionStore((state) => state.loadSubscriptionGroups);
  const openGroups = useUiStore((state) => state.openSidebarGroups);
  const toggleGroup = useUiStore((state) => state.toggleSidebarGroup);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = usePreference(SETTINGS.SUBS_SELECTED_GROUP);
  const onSubscriptions = useLocation().pathname === '/subscriptions';

  useEffect(() => {
    if (!loaded) void loadGroups();
  }, [loaded, loadGroups]);

  const byId = useMemo(() => new Map(channels.map((channel, index) => [channel.id, { channel, pinned: index < pinnedCount }])), [channels, pinnedCount]);
  const rows = useMemo(
    () => railRows(groups, channels.map((channel) => channel.id), new Set(openGroups), unfolded, GROUP_CHANNEL_LIMIT),
    [groups, channels, openGroups, unfolded],
  );
  const shownChannels = useMemo(
    () => [...new Set(rows.flatMap((row) => (row.kind === 'channel' ? [row.channelId] : [])))].flatMap((id) => {
      const entry = byId.get(id);
      return entry ? [entry.channel] : [];
    }),
    [rows, byId],
  );
  useSubscriptionAvatarHydration(shownChannels);

  if (rows.length === 0) return null;
  return (
    <nav className="mb-1.5 mt-1 flex flex-col gap-1.5">
      {rows.map((row) => {
        if (row.kind === 'channel') {
          const entry = byId.get(row.channelId);
          if (!entry) return null;
          return (
            <div key={`${row.group}/${row.channelId}`} className={indent(row.depth)}>
              <SidebarChannelItem channel={entry.channel} pinned={entry.pinned} onNavigate={closeOverlay} />
            </div>
          );
        }
        if (row.kind === 'more') {
          return (
            <div key={`${row.group}/more`} className={indent(row.depth)}>
              <SidebarItem
                icon={row.showingAll ? <ChevronUp className="h-5 w-5 shrink-0" /> : <ChevronDown className="h-5 w-5 shrink-0" />}
                label={getString(row.showingAll ? 'sidebar_show_less' : 'sidebar_show_more')}
                onClick={() =>
                  setUnfolded((current) => {
                    const next = new Set(current);
                    if (row.showingAll) next.delete(row.group);
                    else next.add(row.group);
                    return next;
                  })
                }
              />
            </div>
          );
        }
        const { name } = row.group;
        const FolderIcon = row.open ? FolderOpen : Folder;
        return (
          <div key={name} className={`relative ${indent(row.depth)}`}>
            <SidebarItem
              to="/subscriptions"
              icon={<FolderIcon className="h-5 w-5 shrink-0" />}
              label={name}
              isActive={onSubscriptions && selected === name}
              // Keeps the label clear of the button over the row's end.
              rightElement={row.canOpen ? <span className="block w-6" /> : undefined}
              onClick={() => {
                setSelected(name);
                closeOverlay?.();
              }}
              onOpenInNewTab={(to, title) => {
                setSelected(name);
                return openInNewTab(to, title);
              }}
            />
            {row.canOpen ? (
              <span className="absolute end-4 top-1.5">
                <GroupToggle name={name} open={row.open} contents onToggle={() => toggleGroup(name)} />
              </span>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
