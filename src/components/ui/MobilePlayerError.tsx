import { useState } from "react";
import { AlertTriangle, Check, Copy } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import type { PlayerErrorStateProps } from "./PlayerErrorState";
import { UpcomingCountdown } from "./UpcomingCountdown";

const COPIED_MS = 2000;

const ACTION =
  "flex h-9 min-w-0 flex-1 basis-auto items-center justify-center whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition-transform active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/**
 * A playback error on a phone: what happened and what to do in full, with the actions in the rows below.
 * `overlay` fits under the top controls of a 16:9 player across a 375 pt screen, with the logs behind an
 * icon so that the actions take one row, and leaves only the title in the mini player; `compact` is the
 * music player's card.
 */
export function MobilePlayerError({
  error,
  onRetry,
  onCopyLogs,
  onOpenInBrowser,
  variant = "overlay",
  className = "",
  upcomingAction,
}: PlayerErrorStateProps) {
  const [copied, setCopied] = useState(false);
  const card = variant === "compact";
  const quiet = `${ACTION} ${card ? "bg-chrome-neutral-500/20 text-chrome-neutral-100" : "bg-chrome-white/15 text-chrome-white"}`;

  const copyLogs = async () => {
    if ((await onCopyLogs?.()) === false) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <div role="alert" className={`@container w-full max-w-sm text-start ${className}`}>
      <div
        className={
          card ? "rounded-3xl border border-outline-soft bg-surface-container/80 p-4 shadow-lg backdrop-blur-xl" : ""
        }
      >
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-chrome-red-500/15 text-chrome-red-400 @max-[15rem]:hidden">
            <AlertTriangle className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              className={`text-[15px] font-semibold leading-snug @max-[15rem]:text-center @max-[15rem]:text-xs ${
                card ? "text-chrome-neutral-100" : "text-chrome-white"
              }`}
            >
              {error.title}
            </h2>
            <p
              className={`mt-0.5 text-[13px] leading-snug @max-[15rem]:hidden ${
                card ? "text-chrome-neutral-400" : "text-chrome-white/75"
              }`}
            >
              {error.hint}
            </p>
          </div>
        </div>
        {error.startsAtMs != null && (
          <div className="mt-2 text-center @max-[15rem]:hidden">
            <UpcomingCountdown startsAtMs={error.startsAtMs} onDue={onRetry} />
            {upcomingAction}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2 empty:hidden @max-[15rem]:hidden">
          {error.retryable && onRetry && (
            <button type="button" onClick={onRetry} className={`${ACTION} bg-primary text-on-primary`}>
              {getString("player_error_retry")}
            </button>
          )}
          {onCopyLogs && (
            <button
              type="button"
              aria-label={getString(copied ? "player_error_logs_copied" : "player_error_copy_logs")}
              onClick={() => void copyLogs()}
              className={card ? quiet : `${quiet} order-last max-w-11`}
            >
              {copied ? <Check size={16} /> : card ? getString("player_error_copy_logs") : <Copy size={16} />}
            </button>
          )}
          {error.canOpenInBrowser && onOpenInBrowser && (
            <button type="button" onClick={onOpenInBrowser} className={quiet}>
              {getString("player_error_open_browser")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
