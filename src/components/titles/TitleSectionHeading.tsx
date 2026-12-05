import type { ReactNode } from "react";

/** The heading over a group of shelves on the Movies & TV page, with an optional credit and action beside it. */
export function TitleSectionHeading({ title, credit, action }: { title: string; credit?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-outline-soft pb-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-bold tracking-tight text-chrome-neutral-100">{title}</h2>
        {action}
      </div>
      {credit ? <p className="text-xs text-chrome-neutral-500">{credit}</p> : null}
    </div>
  );
}
