import { ChevronDown } from 'lucide-react';

export interface ShowMoreButtonProps {
  expanded: boolean;
  label: string;
  onToggle: () => void;
}

/** The quiet "Show more" / "Show less" under a shelf folded to its first cards. */
export function ShowMoreButton({ expanded, label, onToggle }: ShowMoreButtonProps) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="mt-2 inline-flex items-center gap-1 self-start rounded-full px-3 py-1.5 text-sm font-medium text-chrome-neutral-300 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {label}
      <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );
}
