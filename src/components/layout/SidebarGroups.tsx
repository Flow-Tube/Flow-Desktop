import { useEffect, useMemo } from 'react';
import { Folder } from 'lucide-react';
import { useLocation } from 'react-router-dom';

import { openInNewTab } from '../../lib/openTarget';
import { SETTINGS } from '../../lib/settings/schema';
import { groupTree, openRows } from '../../lib/subscriptionGroupTree';
import { usePreference } from '../../lib/usePreference';
import { useSubscriptionStore } from '../../store/useSubscriptionStore';
import { useUiStore } from '../../store/useUiStore';
import { GroupToggle } from '../subscriptions/GroupToggle';
import { SidebarItem } from '../ui/SidebarItem';

const INDENTS = ['', 'ps-3', 'ps-6', 'ps-9', 'ps-12'] as const;

/** The viewer's subscription groups in the side rail. Picking one shows it on the Subscriptions page. */
export function SidebarGroups({ closeOverlay }: { closeOverlay?: () => void }) {
  const groups = useSubscriptionStore((state) => state.subscriptionGroups);
  const loaded = useSubscriptionStore((state) => state.subscriptionGroupsLoaded);
  const loadGroups = useSubscriptionStore((state) => state.loadSubscriptionGroups);
  const openGroups = useUiStore((state) => state.openSidebarGroups);
  const toggleGroup = useUiStore((state) => state.toggleSidebarGroup);
  const [selected, setSelected] = usePreference(SETTINGS.SUBS_SELECTED_GROUP);
  const onSubscriptions = useLocation().pathname === '/subscriptions';

  useEffect(() => {
    if (!loaded) void loadGroups();
  }, [loaded, loadGroups]);

  const rows = useMemo(() => {
    const tree = groupTree(groups);
    const open = new Set(openGroups);
    return openRows(tree, new Set(tree.map((row) => row.group.name).filter((name) => !open.has(name))));
  }, [groups, openGroups]);

  if (rows.length === 0) return null;
  return (
    <nav className="mb-1.5 mt-1 flex flex-col gap-1.5">
      {rows.map(({ group: { name }, depth, hasSubgroups }) => (
        <div key={name} className={`relative ${INDENTS[Math.min(depth, INDENTS.length - 1)]}`}>
          <SidebarItem
            to="/subscriptions"
            icon={<Folder className="h-5 w-5 shrink-0" />}
            label={name}
            isActive={onSubscriptions && selected === name}
            // Keeps the label clear of the button over the row's end.
            rightElement={hasSubgroups ? <span className="block w-6" /> : undefined}
            onClick={() => {
              setSelected(name);
              closeOverlay?.();
            }}
            onOpenInNewTab={(to, title) => {
              setSelected(name);
              return openInNewTab(to, title);
            }}
          />
          {hasSubgroups ? (
            <span className="absolute end-4 top-1.5">
              <GroupToggle name={name} open={openGroups.includes(name)} onToggle={() => toggleGroup(name)} />
            </span>
          ) : null}
        </div>
      ))}
    </nav>
  );
}
