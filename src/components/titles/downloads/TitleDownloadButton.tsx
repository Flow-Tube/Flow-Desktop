import { useRef, useState } from "react";
import { AlertCircle, ArrowDownToLine, Clock, HardDriveDownload, Pause } from "lucide-react";

import { alignToEnd, alignToStart, joinIsolated } from "../../../lib/direction";
import { formatBytes } from "../../../lib/downloadOptions";
import { getString } from "../../../lib/i18n/index";
import { jobFraction, useTitleDownloadActions, useTitleDownloadState } from "../../../lib/titles/useTitleDownloadState";
import { Button } from "../../ui/Button";
import type { MenuAnchor } from "../../ui/AnchoredPortalMenu";
import { MediaMenu } from "../../ui/MediaMenu";
import { ICON_ACTION } from "../TitleActions";
import { downloadMenuActions } from "./downloadMenu";

/** A small ring that fills as a download goes. */
export function ProgressRing({ fraction, size = 18 }: { fraction: number | null; size?: number }) {
  const radius = size / 2 - 2;
  const length = 2 * Math.PI * radius;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={2.5} className="stroke-current opacity-25" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - (fraction ?? 0.08))}
        className={`stroke-primary transition-[stroke-dashoffset] duration-500 ${fraction === null ? "animate-pulse" : ""}`}
      />
    </svg>
  );
}

function useMenu(align: "start" | "end") {
  const ref = useRef<HTMLElement>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const open = () => {
    const rect = ref.current?.getBoundingClientRect();
    if (rect) setAnchor({ top: rect.bottom + 8, flipBottom: rect.top - 8, ...(align === "end" ? alignToEnd(rect) : alignToStart(rect)) });
  };
  return { ref, anchor, open, close: () => setAnchor(null) };
}

interface TitleDownloadButtonProps {
  mediaId: string;
  title: string;
  onDownload: () => void;
  /** Only the icon (a ring while it downloads), with the state as its tooltip. */
  iconOnly?: boolean;
}

/** The title page's Download button: opens the dialog, shows progress, then the saved copy's menu. */
export function TitleDownloadButton({ mediaId, title, onDownload, iconOnly = false }: TitleDownloadButtonProps) {
  const { saved, job } = useTitleDownloadState(mediaId);
  const actions = useTitleDownloadActions();
  const menu = useMenu("start");
  const fraction = job ? jobFraction(job) : null;
  let label = getString("titles_download");
  const iconSize = iconOnly ? 18 : 16;
  let icon = <ArrowDownToLine size={iconSize} />;
  if (job) {
    if (job.status === "failed") {
      label = getString("titles_download_failed_short");
      icon = <AlertCircle size={iconSize} className="text-chrome-red-400" />;
    } else if (job.status === "paused") {
      label = getString("titles_download_paused_short");
      icon = <Pause size={iconSize} />;
    } else if (job.status === "queued" || job.status === "searching") {
      label = getString("titles_download_waiting");
      icon = <Clock size={iconSize} />;
    } else {
      label = getString("titles_download_progress", Math.round((fraction ?? 0) * 100));
      icon = <ProgressRing fraction={fraction} size={iconSize} />;
    }
  } else if (saved) {
    label = getString("titles_downloaded");
    icon = <HardDriveDownload size={iconSize} className="text-primary" />;
  }
  const detail = job && job.totalBytes && job.status === "downloading" ? `${formatBytes(job.bytes) ?? "0"} / ${formatBytes(job.totalBytes)}` : saved ? formatBytes(saved.sizeBytes) : null;
  return (
    <>
      <span ref={menu.ref} className="inline-flex">
      <Button
        type="button"
        variant="tonal"
        aria-haspopup={job || saved ? "menu" : undefined}
        aria-label={iconOnly ? joinIsolated([label, detail]) : undefined}
        title={iconOnly ? joinIsolated([label, detail]) : undefined}
        onClick={() => (job || saved ? menu.open() : onDownload())}
        className={iconOnly ? ICON_ACTION : "focus-visible:ring-2 focus-visible:ring-primary"}
      >
        {icon}
        {iconOnly ? null : (
          <>
            {label}
            {detail ? <span className="text-xs font-normal tabular-nums opacity-75">{detail}</span> : null}
          </>
        )}
      </Button>
      </span>
      {menu.anchor ? (
        <MediaMenu anchor={menu.anchor} onClose={menu.close} actions={downloadMenuActions(saved, job, actions)} header={{ title }} />
      ) : null}
    </>
  );
}

/** An episode row's download button: a plain icon, a ring while it downloads, then its menu. */
export function EpisodeDownloadButton({ mediaId, title, onDownload }: { mediaId: string; title: string; onDownload: () => void }) {
  const { saved, job } = useTitleDownloadState(mediaId);
  const actions = useTitleDownloadActions();
  const menu = useMenu("end");
  const fraction = job ? jobFraction(job) : null;
  const label = job
    ? job.status === "failed"
      ? getString("titles_download_failed_short")
      : job.status === "paused"
        ? getString("titles_download_paused_short")
        : getString("titles_download_progress", Math.round((fraction ?? 0) * 100))
    : saved
      ? getString("titles_downloaded")
      : getString("titles_download");
  return (
    <>
      <button
        ref={(node) => {
          menu.ref.current = node;
        }}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup={job || saved ? "menu" : undefined}
        onClick={() => (job || saved ? menu.open() : onDownload())}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {job ? (
          job.status === "failed" ? (
            <AlertCircle className="h-5 w-5 text-chrome-red-400" />
          ) : job.status === "queued" || job.status === "searching" ? (
            <Clock className="h-5 w-5" />
          ) : job.status === "paused" ? (
            <Pause className="h-5 w-5" />
          ) : (
            <ProgressRing fraction={fraction} size={20} />
          )
        ) : saved ? (
          <HardDriveDownload className="h-5 w-5 text-primary" />
        ) : (
          <ArrowDownToLine className="h-5 w-5" />
        )}
      </button>
      {menu.anchor ? (
        <MediaMenu anchor={menu.anchor} onClose={menu.close} actions={downloadMenuActions(saved, job, actions)} header={{ title }} />
      ) : null}
    </>
  );
}
