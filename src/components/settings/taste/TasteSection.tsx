import type { ReactNode } from "react";

interface TasteSectionProps {
  title: string;
  description: string;
  /** A button beside the title. */
  action?: ReactNode;
  children: ReactNode;
}

/** One full-width card of Your taste. */
export function TasteSection({ title, description, action, children }: TasteSectionProps) {
  return (
    <section className="col-span-12 rounded-2xl surface-panel p-5" data-setting-title={title}>
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-medium text-chrome-neutral-200">{title}</h2>
          <p className="mt-1 text-sm text-chrome-neutral-400">{description}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
