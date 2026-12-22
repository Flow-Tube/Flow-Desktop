import type { ReactNode } from "react";
import { Check } from "lucide-react";

/** One choice of a player sheet, with a check mark on the one in effect. */
export function CheckRow({
  label,
  subtitle,
  badge,
  selected,
  onClick,
}: {
  label: string;
  subtitle?: string;
  badge?: ReactNode;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-start active:bg-surface-container-highest"
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0">
          <span className={`block truncate text-[15px] ${selected ? "font-semibold text-primary" : "font-medium text-chrome-neutral-100"}`}>
            {label}
          </span>
          {subtitle ? <span className="block truncate text-xs text-chrome-neutral-400">{subtitle}</span> : null}
        </span>
        {badge}
      </span>
      {selected && <Check className="h-5 w-5 shrink-0 text-primary" />}
    </button>
  );
}
