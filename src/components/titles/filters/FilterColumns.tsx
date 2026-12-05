import { Check } from "lucide-react";

import { Column, optionClass } from "../../search/SearchFilterPanel";

export interface Choice<T extends string | number> {
  value: T;
  label: string;
}

/** One pick from a list; `null` is the Any row. */
export function PickColumn<T extends string | number>({
  title,
  anyLabel,
  choices,
  value,
  onPick,
}: {
  title: string;
  anyLabel: string;
  choices: Choice<T>[];
  value: T | null;
  onPick: (value: T | null) => void;
}) {
  const rows: Array<Choice<T> & { any?: boolean }> = [{ value: null as unknown as T, label: anyLabel, any: true }, ...choices];
  return (
    <Column title={title}>
      <div role="radiogroup" aria-label={title} className="flex flex-col gap-0.5">
        {rows.map((row) => {
          const selected = row.any ? value === null : row.value === value;
          return (
            <button key={row.any ? "any" : String(row.value)} type="button" role="radio" aria-checked={selected} onClick={() => onPick(row.any ? null : row.value)} className={optionClass(selected)}>
              <span aria-hidden="true" className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border-[1.5px] ${selected ? "border-chrome-neutral-100" : "border-chrome-neutral-500"}`}>
                {selected && <span className="h-2 w-2 rounded-full bg-chrome-neutral-100" />}
              </span>
              <span dir="auto" className="min-w-0 break-words">{row.label}</span>
            </button>
          );
        })}
      </div>
    </Column>
  );
}

/** Several picks from a list; any of them matches. `full` spans the panel, names whole. */
export function ToggleColumn<T extends string | number>({
  title,
  choices,
  values,
  onToggle,
  wide = false,
  full = false,
}: {
  title: string;
  choices: Choice<T>[];
  values: readonly T[];
  onToggle: (value: T) => void;
  wide?: boolean;
  full?: boolean;
}) {
  const rows = choices.map((choice) => {
        const selected = values.includes(choice.value);
        return (
          <button
            key={String(choice.value)}
            type="button"
            role="checkbox"
            aria-checked={selected}
            onClick={() => onToggle(choice.value)}
            // A gap, so two picked rows' highlights don't run into one block.
            className={`${optionClass(selected)} ${full ? "" : "mb-0.5"}`}
          >
            <span
              aria-hidden="true"
              className={`grid h-4 w-4 shrink-0 place-items-center rounded border-[1.5px] ${selected ? "border-chrome-neutral-100 bg-chrome-neutral-100 text-background" : "border-chrome-neutral-500"}`}
            >
              {selected && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            <span dir="auto" className={full ? "min-w-0" : "min-w-0 truncate"}>
              {choice.label}
            </span>
          </button>
        );
      });
  if (!full) {
    return (
      <Column title={title} wide={wide}>
        {rows}
      </Column>
    );
  }
  return (
    <div role="group" aria-label={title} className="col-span-full min-w-0">
      <h3 className="mb-2 border-b border-outline-soft pb-1.5 text-xs font-semibold text-chrome-neutral-400">{title}</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-2 gap-y-0.5">{rows}</div>
    </div>
  );
}

export const toggled = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
