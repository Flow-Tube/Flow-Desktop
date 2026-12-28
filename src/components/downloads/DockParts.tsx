import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, type Transition } from "framer-motion";
import { AlertCircle, CheckCircle2, Film, Pause, Play, X } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";
import { DOWNLOAD_SURFACE_SPRING } from "./surface";

/** A finished card slides away after this long, unless the pointer is on it. */
const AUTO_DISMISS_MS = 6000;
/** Rows a batch card lists before summing up the rest. */
const GROUP_ROWS = IS_ADAPTIVE_LAYOUT ? 2 : 4;

export const DOCK_EXIT = { opacity: 0, x: -48 };
export const DOCK_EXIT_TRANSITION: Transition = { duration: 0.3, ease: "easeIn" };

/** Slides a finished card away after a while; the timer waits while it is hovered. */
export function useAutoDismiss(finished: boolean, hovered: boolean, onDismiss: () => void) {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  useEffect(() => {
    if (!finished || hovered) return;
    const handle = window.setTimeout(() => onDismissRef.current(), AUTO_DISMISS_MS);
    return () => clearTimeout(handle);
  }, [finished, hovered]);
}

/** The last two folders of a saved file's path, "Movies › Heat (1995)". */
export function folderOf(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.slice(-3, -1).join(" › ");
}

export function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-highest hover:text-chrome-neutral-100"
    >
      {children}
    </button>
  );
}

export function TextAction({ onClick, children, primary }: { onClick: () => void; children: ReactNode; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors duration-200 ease-out ${
        primary
          ? "bg-surface-container-highest text-chrome-neutral-100 hover:bg-surface-container-low"
          : "text-chrome-neutral-300 hover:bg-surface-container-highest"
      }`}
    >
      {children}
    </button>
  );
}

export function ProgressEdge({ fraction, muted }: { fraction: number | null; muted?: boolean }) {
  return (
    <div className="absolute inset-x-0 bottom-0 h-[3px] bg-surface-container-highest">
      <div
        className={`h-full bg-[var(--color-primary)] transition-[width] duration-200 ease-out ${
          fraction == null ? "w-1/3 animate-pulse" : ""
        } ${muted ? "opacity-45" : ""}`}
        style={fraction == null ? undefined : { width: `${Math.round(fraction * 100)}%` }}
      />
    </div>
  );
}

/** One line of a batch card, from any kind of download. */
export interface DockRow {
  id: string;
  art: ReactNode;
  title: string;
  /** Still going: draws a progress bar. */
  running: boolean;
  fraction: number | null;
  /** The mark at the row's end; a running row without one shows its percent. */
  mark: "done" | "failed" | "paused" | null;
}

function GroupRow({ row }: { row: DockRow }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 border-t border-outline-soft px-3 py-2">
      {row.art}
      <div className="min-w-0">
        <div dir="auto" className="truncate text-xs text-chrome-neutral-200">{row.title}</div>
        {row.running ? (
          <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-surface-container-highest">
            <div
              className={`h-full bg-[var(--color-primary)] ${row.fraction == null ? "w-1/3 animate-pulse" : ""}`}
              style={row.fraction == null ? undefined : { width: `${Math.round(row.fraction * 100)}%` }}
            />
          </div>
        ) : null}
      </div>
      <span className="font-mono text-[11px] text-chrome-neutral-500">
        {row.mark === "done" ? (
          <CheckCircle2 size={15} className="text-chrome-neutral-300" />
        ) : row.mark === "failed" ? (
          <AlertCircle size={15} className="text-chrome-red-400" />
        ) : row.mark === "paused" ? (
          <Pause size={14} />
        ) : row.fraction != null ? (
          `${Math.round(row.fraction * 100)}%`
        ) : null}
      </span>
    </div>
  );
}

export type GroupState = "running" | "paused" | "done" | "failed";

/** A batch of downloads, an album or a season: a header with totals, then up to four rows. */
export function GroupDockCard({
  title,
  detail,
  rows,
  fraction,
  state,
  artwork,
  onOpen,
  onTogglePause,
  onCancelAll,
  onDismiss,
}: {
  title: string;
  detail: string;
  rows: DockRow[];
  fraction: number | null;
  state: GroupState;
  artwork?: ReactNode;
  onOpen?: () => void;
  onTogglePause?: () => void;
  onCancelAll?: () => void;
  onDismiss: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const running = state === "running" || state === "paused";
  useAutoDismiss(state === "done", hovered, onDismiss);
  const shown = rows.slice(0, GROUP_ROWS);
  const more = rows.length - shown.length;

  return (
    <motion.div
      layout
      layoutDependency={`${state}:${shown.length}:${more > 0 ? 1 : 0}`}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ ...DOCK_EXIT, transition: DOCK_EXIT_TRANSITION }}
      transition={DOWNLOAD_SURFACE_SPRING}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={
        onOpen
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") onOpen();
            }
          : undefined
      }
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className={`relative overflow-hidden rounded-2xl ${
        IS_ADAPTIVE_LAYOUT
          ? "border border-chrome-white/12 bg-surface-container-high/92 shadow-lg backdrop-blur-xl"
          : "bg-surface-container-high"
      } ${
        onOpen ? "cursor-pointer transition-colors duration-200 ease-out hover:bg-surface-container-highest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" : ""
      }`}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5">
        {artwork ?? (
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-surface-container-highest text-chrome-neutral-300">
            {state === "done" ? <CheckCircle2 size={17} /> : state === "failed" ? <AlertCircle size={17} /> : <Film size={17} />}
          </div>
        )}
        <div className="min-w-0">
          <div dir="auto" className="truncate text-sm font-semibold text-chrome-neutral-100">{title}</div>
          <div className="truncate font-mono text-xs text-chrome-neutral-500">{detail}</div>
        </div>
        <div className="flex items-center gap-0.5">
          {running && onTogglePause ? (
            <IconButton
              label={state === "paused" ? getString("download_queue_resume_all") : getString("download_queue_pause_all")}
              onClick={onTogglePause}
            >
              {state === "paused" ? <Play size={15} /> : <Pause size={15} />}
            </IconButton>
          ) : null}
          {running && onCancelAll ? (
            <IconButton label={getString("download_queue_cancel_all")} onClick={onCancelAll}>
              <X size={15} />
            </IconButton>
          ) : !running ? (
            <IconButton label={getString("close")} onClick={onDismiss}>
              <X size={15} />
            </IconButton>
          ) : null}
        </div>
      </div>
      {shown.map((row) => (
        <GroupRow key={row.id} row={row} />
      ))}
      {more > 0 ? (
        <div className="border-t border-outline-soft px-3 py-1.5 text-xs text-chrome-neutral-500">
          {getString("download_more_items", more)}
        </div>
      ) : null}
      {running ? <ProgressEdge fraction={fraction} /> : null}
    </motion.div>
  );
}
