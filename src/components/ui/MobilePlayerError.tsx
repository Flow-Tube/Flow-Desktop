import { useState, type ReactNode } from "react";
import { AlertTriangle, Check, CircleAlert, Copy, ExternalLink } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import type { PlayerErrorStateProps } from "./PlayerErrorState";
import { UpcomingCountdown } from "./UpcomingCountdown";

const COPIED_MS = 2000;

const ACTION =
  "flex h-9 min-w-0 flex-1 basis-auto items-center justify-center whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition-transform active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/**
 * A playback error on a phone: what happened and what to do in full, with the actions below.
 * `overlay` fits under the top controls of a 16:9 player across a 375 pt screen, with the logs behind an
 * icon so that the actions take one row, and leaves only the title in the mini player; `compact` is a dark
 * card over other content, and `cover` fills the music player's cover.
 */
export function MobilePlayerError({
  variant = "overlay",
  ...props
}: Omit<PlayerErrorStateProps, "variant"> & { variant?: PlayerErrorStateProps["variant"] | "cover" }) {
  return variant === "overlay" ? <OverVideo {...props} /> : <OverMusic {...props} cover={variant === "cover"} />;
}

type VariantProps = Omit<PlayerErrorStateProps, "variant">;

/** Copies the report about the error, and says for a moment that it did. */
function useCopied(onCopyLogs: PlayerErrorStateProps["onCopyLogs"]) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if ((await onCopyLogs?.()) === false) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), COPIED_MS);
  };
  return { copied, copy };
}

function OverMusic({ error, onRetry, onCopyLogs, onOpenInBrowser, className = "", cover }: VariantProps & { cover: boolean }) {
  const { copied, copy } = useCopied(onCopyLogs);
  const quiet =
    "inline-flex min-h-11 items-center gap-1.5 px-1 text-[13px] font-semibold text-chrome-white/85 active:opacity-60 focus-visible:outline-none focus-visible:underline";
  return (
    <div
      role="alert"
      className={`flex w-full flex-col items-center justify-center text-center text-chrome-white ${
        cover ? "h-full overflow-y-auto px-5 py-3" : "max-w-sm rounded-[20px] border border-chrome-white/10 bg-chrome-black/95 px-4 pb-1 pt-4 shadow-2xl shadow-chrome-black/50"
      } ${className}`}
    >
      {cover && <CircleAlert className="mb-2.5 h-9 w-9 shrink-0" strokeWidth={1.8} />}
      <h2 className={`font-semibold leading-snug ${cover ? "text-[17px]" : "text-[15px]"}`}>{error.title}</h2>
      <p className="mt-1 max-w-72 text-[13px] leading-snug text-chrome-white/75">{error.hint}</p>
      {error.startsAtMs != null && (
        <div className="mt-2">
          <UpcomingCountdown startsAtMs={error.startsAtMs} onDue={onRetry} />
        </div>
      )}
      {error.retryable && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className={`shrink-0 rounded-full bg-chrome-white px-6 text-[15px] font-semibold text-chrome-black transition-transform active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            cover ? "mt-4 h-11" : "mt-3 h-10"
          }`}
        >
          {getString("player_error_retry")}
        </button>
      )}
      <div className="mt-1 flex flex-wrap justify-center gap-x-5 empty:hidden">
        {onCopyLogs && (
          <button type="button" onClick={() => void copy()} className={quiet}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {getString(copied ? "ios_error_text_copied" : "ios_error_copy_text")}
          </button>
        )}
        {error.canOpenInBrowser && onOpenInBrowser && (
          <button type="button" onClick={onOpenInBrowser} className={quiet}>
            <ExternalLink size={15} />
            {getString("player_error_open_browser")}
          </button>
        )}
      </div>
    </div>
  );
}

function OverVideo({ error, onRetry, onCopyLogs, onOpenInBrowser, className = "", upcomingAction }: VariantProps) {
  const { copied, copy } = useCopied(onCopyLogs);
  const quiet = `${ACTION} bg-chrome-white/15 text-chrome-white`;

  if (error.startsAtMs != null) {
    return (
      <NotStartedYet
        error={error}
        startsAtMs={error.startsAtMs}
        onDue={onRetry}
        onOpenInBrowser={error.canOpenInBrowser ? onOpenInBrowser : undefined}
        reminder={upcomingAction}
        className={className}
      />
    );
  }

  return (
    <div role="alert" className={`@container w-full max-w-sm text-start ${className}`}>
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-chrome-red-500/15 text-chrome-red-400 @max-[15rem]:hidden">
          <AlertTriangle className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold leading-snug text-chrome-white @max-[15rem]:text-center @max-[15rem]:text-xs">
            {error.title}
          </h2>
          <p className="mt-0.5 text-[13px] leading-snug text-chrome-white/75 @max-[15rem]:hidden">{error.hint}</p>
        </div>
      </div>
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
            onClick={() => void copy()}
            className={`${quiet} order-last max-w-11`}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
          </button>
        )}
        {error.canOpenInBrowser && onOpenInBrowser && (
          <button type="button" onClick={onOpenInBrowser} className={quiet}>
            {getString("player_error_open_browser")}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * A premiere or stream that has not started is no error: the time left comes first, and there is nothing to
 * retry or to log. Everything fits into a 16:9 player across a 375 pt screen, below its top controls.
 */
function NotStartedYet({
  error,
  startsAtMs,
  onDue,
  onOpenInBrowser,
  reminder,
  className,
}: {
  error: PlayerErrorStateProps["error"];
  startsAtMs: number;
  onDue?: () => void;
  onOpenInBrowser?: () => void;
  reminder: ReactNode;
  className: string;
}) {
  return (
    <div role="status" className={`@container w-full max-w-sm text-center ${className}`}>
      <div className="[&>p]:mt-0 [&>p]:text-lg [&>p]:text-chrome-white @max-[15rem]:[&>p]:text-xs">
        <UpcomingCountdown startsAtMs={startsAtMs} onDue={onDue} />
      </div>
      <p className="mx-auto mt-1 max-w-72 text-[13px] leading-snug text-chrome-white/75 @max-[15rem]:hidden">{error.hint}</p>
      <div className="mt-3 flex items-center justify-center gap-2 @max-[15rem]:hidden [&>button]:mt-0 [&>button]:h-9">
        {reminder}
        {onOpenInBrowser && (
          <button
            type="button"
            onClick={onOpenInBrowser}
            aria-label={getString("player_error_open_browser")}
            className="grid w-9 place-items-center rounded-full bg-surface-container-high text-chrome-neutral-100 transition-transform active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ExternalLink size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
