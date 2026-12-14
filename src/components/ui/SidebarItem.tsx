import { useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { RailTooltip } from './RailTooltip';
import { wantsBackgroundTab } from '../../lib/clickIntent';
import { RAIL_RETURN } from '../../lib/tabs/railReturn';

type SidebarItemProps = {
  icon: ReactNode;
  activeIcon?: ReactNode;
  label: string;
  isActive?: boolean;
  to?: string;
  end?: boolean;
  onClick?: () => void;
  rightElement?: ReactNode;
  /** Icon only, with the label as a tooltip. */
  collapsed?: boolean;
  /** Middle-click or Cmd/Ctrl-click on a link: open its page in a background tab, named `title`. Returns false when none opened. */
  onOpenInNewTab?: (to: string, title?: string) => boolean;
  /** Right-click: the point to open a menu at. */
  onContextMenu?: (point: { x: number; y: number }) => void;
};

const baseClasses =
  'relative mx-2 flex h-10 shrink-0 cursor-pointer items-center rounded-full text-sm transition-colors duration-200 ease-out';
const idleClasses = 'text-chrome-neutral-300 hover:bg-surface-container-low hover:text-chrome-neutral-100';
const activeClasses = 'bg-surface-container-high font-medium text-chrome-neutral-100';

function ItemContent({ icon, label, active, rightElement }: { icon: ReactNode; label: string; active: boolean; rightElement?: ReactNode }) {
  return (
    <>
      <span className={`grid w-14 shrink-0 place-items-center ${active ? 'text-[var(--color-primary)]' : ''}`}>
        {icon}
      </span>
      <span className="sidebar-label min-w-0 flex-1 truncate pe-3 text-start">{label}</span>
      {rightElement && <span className="sidebar-label ms-auto shrink-0 pe-3">{rightElement}</span>}
    </>
  );
}

export function SidebarItem({
  icon,
  activeIcon,
  label,
  isActive,
  to,
  end,
  onClick,
  rightElement,
  collapsed = false,
  onOpenInNewTab,
  onContextMenu,
}: SidebarItemProps) {
  const [tooltipAnchor, setTooltipAnchor] = useState<DOMRect | null>(null);
  const tooltipHandlers = collapsed
    ? {
      'aria-label': label,
      onMouseEnter: (event: React.MouseEvent<HTMLElement>) => setTooltipAnchor(event.currentTarget.getBoundingClientRect()),
      onMouseLeave: () => setTooltipAnchor(null),
      onFocus: (event: React.FocusEvent<HTMLElement>) => setTooltipAnchor(event.currentTarget.getBoundingClientRect()),
      onBlur: () => setTooltipAnchor(null),
    }
    : {};
  const tooltip = collapsed && tooltipAnchor ? <RailTooltip label={label} anchor={tooltipAnchor} /> : null;
  const contextMenuHandler = onContextMenu
    ? {
      onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
        event.preventDefault();
        onContextMenu({ x: event.clientX, y: event.clientY });
      },
    }
    : {};

  if (to) {
    return (
      <>
        <NavLink
          to={to}
          end={end}
          state={RAIL_RETURN}
          onClick={(event) => {
            setTooltipAnchor(null);
            if (onOpenInNewTab && wantsBackgroundTab(event) && onOpenInNewTab(to, label)) {
              event.preventDefault();
              return;
            }
            onClick?.();
          }}
          onAuxClick={(event) => {
            if (event.button === 1 && onOpenInNewTab?.(to, label)) event.preventDefault();
          }}
          className={({ isActive: navActive }) => `${baseClasses} ${(isActive ?? navActive) ? activeClasses : idleClasses}`}
          {...tooltipHandlers}
          {...contextMenuHandler}
        >
          {({ isActive: navActive }) => {
            const active = isActive ?? navActive;
            return <ItemContent icon={active ? (activeIcon ?? icon) : icon} label={label} active={active} rightElement={rightElement} />;
          }}
        </NavLink>
        {tooltip}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        className={`${baseClasses} ${isActive ? activeClasses : idleClasses}`}
        {...tooltipHandlers}
      >
        <ItemContent icon={isActive ? (activeIcon ?? icon) : icon} label={label} active={!!isActive} rightElement={rightElement} />
      </button>
      {tooltip}
    </>
  );
}
