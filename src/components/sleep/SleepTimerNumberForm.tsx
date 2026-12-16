import { useState } from "react";

import { getString } from "../../lib/i18n/index";

interface SleepTimerNumberFormProps {
  placeholder: string;
  invalidText: string;
  /** The value from the typed text, or null when it is not one the timer takes. */
  parse: (text: string) => number | null;
  onStart: (value: number) => void;
  tone?: "video" | "music";
}

/** A typed number and Start, for a custom time or a song count. */
export function SleepTimerNumberForm({
  placeholder,
  invalidText,
  parse,
  onStart,
  tone = "music",
}: SleepTimerNumberFormProps) {
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);

  const inputTone =
    tone === "video"
      ? "border-chrome-white/15 bg-chrome-white/5 text-chrome-zinc-100 placeholder:text-chrome-zinc-400 focus:border-chrome-white/35"
      : "border-outline-soft bg-surface-container text-chrome-neutral-100 placeholder:text-chrome-neutral-500 focus:border-[var(--color-primary)]/60";

  return (
    <div className="space-y-1">
      <form
        className="flex items-center gap-2"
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
          className={`h-9 min-w-0 flex-1 rounded-xl border px-3 text-sm tabular-nums outline-none transition-colors ${inputTone}`}
        />
        <button
          type="submit"
          className="h-9 shrink-0 rounded-xl bg-[var(--color-primary)] px-3.5 text-xs font-semibold text-[var(--color-on-primary)] transition-opacity hover:opacity-90"
        >
          {getString("sleep_timer_start")}
        </button>
      </form>
      {invalid && <p className="px-1 text-xs text-chrome-red-400">{invalidText}</p>}
    </div>
  );
}
