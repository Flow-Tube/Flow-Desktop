import { getString } from "../../../lib/i18n/index";
import type { SlowStart } from "../../../lib/titles/useTitlePlayback";

const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1);

function progressText({ received, expected }: SlowStart): string {
  if (received === null) return getString("titles_player_slow_source_waiting");
  if (expected !== null && expected > received) return getString("titles_player_slow_source", megabytes(received), megabytes(expected));
  return getString("titles_player_slow_source_loaded", megabytes(received));
}

/** Under the spinner while a slow source starts: how much has loaded, and a way to move on. */
export function SlowStartNotice({ slow, onTryAnother }: { slow: SlowStart; onTryAnother: () => void }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-1/2 z-30 mt-12 flex justify-center px-6">
      <div
        role="status"
        className="pointer-events-auto flex max-w-full items-center gap-3 rounded-full border border-chrome-toast-border bg-chrome-toast/95 py-1.5 pe-1.5 ps-4 text-sm text-chrome-neutral-100"
      >
        <span className="truncate tabular-nums">{progressText(slow)}</span>
        <button
          type="button"
          onClick={onTryAnother}
          className="shrink-0 rounded-full px-3 py-1 font-semibold text-primary transition-colors duration-200 ease-out hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {getString("titles_player_try_another")}
        </button>
      </div>
    </div>
  );
}
