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
      <div role="radiogroup" aria-label={title} className="flex flex-col">
        {rows.map((row) => {
          const selected = row.any ? value === null : row.value === value;
          return (
            <button key={row.any ? "any" : String(row.value)} type="button" role="radio" aria-checked={selected} onClick={() => onPick(row.any ? null : row.value)} className={optionClass(selected)}>
              <span aria-hidden="true" className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border-[1.5px] ${selected ? "border-chrome-neutral-100" : "border-chrome-neutral-500"}`}>
                {selected && <span className="h-2 w-2 rounded-full bg-chrome-neutral-100" />}
              </span>
              <span dir="auto" className="min-w-0 truncate">{row.label}</span>
            </button>
          );
        })}
      </div>
    </Column>
  );
}

/** Several picks from a list; any of them matches. */
export function ToggleColumn<T extends string | number>({
  title,
  choices,
  values,
  onToggle,
  wide = false,
}: {
  title: string;
  choices: Choice<T>[];
  values: readonly T[];
  onToggle: (value: T) => void;
  wide?: boolean;
}) {
  return (
    <Column title={title} wide={wide}>
      {choices.map((choice) => {
        const selected = values.includes(choice.value);
        return (
          <button key={String(choice.value)} type="button" role="checkbox" aria-checked={selected} onClick={() => onToggle(choice.value)} className={optionClass(selected)}>
            <span
              aria-hidden="true"
              className={`grid h-4 w-4 shrink-0 place-items-center rounded border-[1.5px] ${selected ? "border-chrome-neutral-100 bg-chrome-neutral-100 text-background" : "border-chrome-neutral-500"}`}
            >
              {selected && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            <span dir="auto" className="min-w-0 truncate">{choice.label}</span>
          </button>
        );
      })}
    </Column>
  );
}

export const toggled = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
