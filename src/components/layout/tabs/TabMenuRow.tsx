import type { ReactNode } from 'react';

export function TabMenuRow({ icon, label, onSelect }: { icon: ReactNode; label: string; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-start text-sm text-chrome-zinc-300 transition-colors duration-200 ease-out hover:bg-chrome-zinc-800 hover:text-chrome-zinc-100 focus-visible:bg-chrome-zinc-800 focus-visible:outline-none"
    >
      <span className="grid h-4 w-4 shrink-0 place-items-center text-chrome-neutral-400">{icon}</span>
      <span dir="auto" className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

export function TabMenuSeparator() {
  return <div role="separator" className="mx-1.5 my-1.5 border-t border-outline-soft" />;
}

export const TAB_MENU_CLASS = 'z-[70] w-60 overflow-hidden rounded-xl border border-outline-soft bg-surface-container-high py-1.5';
