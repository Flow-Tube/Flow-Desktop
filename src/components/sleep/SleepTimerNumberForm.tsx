import { useState } from "react";

import { getString } from "../../lib/i18n/index";

interface SleepTimerNumberFormProps {
  placeholder: string;
  invalidText: string;
  /** The value from the typed text, or null when it is not one the timer takes. */
  parse: (text: string) => number | null;
  onStart: (value: number) => void;
}

/** A typed number and Start, for a custom time or a song count. */
export function SleepTimerNumberForm({ placeholder, invalidText, parse, onStart }: SleepTimerNumberFormProps) {
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);

  return (
    <>
      <form
        className="flex items-center gap-2 px-3 py-1"
        onSubmit={(event) => {
          event.preventDefault();
          const value = parse(text);
          if (value === null) setInvalid(true);
          else onStart(value);
        }}
      >
        <input
          type="text"
          inputMode="numeric"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setInvalid(false);
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-invalid={invalid}
          className="h-9 min-w-0 flex-1 rounded-md border border-chrome-neutral-700 bg-transparent px-2 text-sm text-chrome-neutral-100 outline-none placeholder:text-chrome-neutral-500 focus:border-chrome-neutral-500"
        />
        <button
          type="submit"
          className="h-9 shrink-0 rounded-full bg-[var(--color-primary)] px-3 text-sm font-medium text-[var(--color-on-primary)]"
        >
          {getString("sleep_timer_start")}
        </button>
      </form>
      {invalid && <p className="px-3 text-xs text-chrome-red-400">{invalidText}</p>}
    </>
  );
}
