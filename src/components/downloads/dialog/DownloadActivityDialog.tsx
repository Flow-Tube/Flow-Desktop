import { useEffect } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  Clipboard,
  Download,
  Loader2,
  Pause,
  Play,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";

import {
  cancelDownload,
  pauseDownload,
  resumeDownload,
  retryDownload,
  type DownloadProgress,
} from "../../../lib/api/downloads";
import { IS_ADAPTIVE_LAYOUT } from "../../../lib/adaptive/runtime";
import { copyText } from "../../../lib/clipboard";
import { joinIsolated } from "../../../lib/direction";
import { formatSpeed, formatTimeLeft } from "../../../lib/downloadOptions";
import { getString } from "../../../lib/i18n/index";
import { useDownloadItemActions, useDownloadItemArtwork } from "../../../lib/useDownloadItem";
import { useDownloadLogs } from "../../../lib/useDownloadLogs";
import { useProxiedImageUrl } from "../../../lib/useProxiedImageUrl";
import { useDownloadStore } from "../../../store/useDownloadStore";
import { useUiStore } from "../../../store/useUiStore";
import { Button } from "../../ui/Button";
import { DOWNLOAD_SURFACE_SPRING } from "../surface";
import { SectionLabel } from "./DownloadDialogShell";

const IOS_GLASS_BUTTON =
  "border border-chrome-white/15 bg-chrome-white/12 shadow-[inset_0_1px_0_rgb(255_255_255/0.16)] backdrop-blur-xl";

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return getString("download_size_unknown");
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/** The details view shares a `layoutId` with its dock card, so it grows out of the
 *  card and collapses back into it. */
function MorphFrame({ children, onClose, morphId }: { children: React.ReactNode; onClose: () => void; morphId: string }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (IS_ADAPTIVE_LAYOUT) {
    return (
      <div className="pointer-events-none fixed inset-0 z-[120] grid place-items-end px-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pt-[max(0.75rem,env(safe-area-inset-top,0px))] sm:place-items-center">
        <motion.div
          role="dialog"
          aria-modal="true"
          layoutId={morphId}
          layout
          transition={DOWNLOAD_SURFACE_SPRING}
          className="pointer-events-auto flex max-h-full w-full max-w-[560px] flex-col overflow-hidden rounded-3xl border border-chrome-white/12 bg-background shadow-2xl"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.18, delay: 0.05 }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {children}
          </motion.div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[120] grid place-items-center p-5">
      <motion.div
        role="dialog"
        aria-modal="true"
        layoutId={morphId}
        layout
        transition={DOWNLOAD_SURFACE_SPRING}
        className="pointer-events-auto w-full max-w-[560px] overflow-hidden rounded-2xl border border-outline-soft bg-surface p-6"
      >
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18, delay: 0.05 }}>
          {children}
        </motion.div>
      </motion.div>
    </div>
  );
}

function DialogHeader({
  icon,
  title,
  subtitle,
  onClose,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClose: () => void;
}) {
  return (
    <div className="flex items-start gap-4">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-container-high text-chrome-neutral-200">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="text-xl font-bold tracking-tight text-chrome-neutral-100">{title}</h2>
        <p className="mt-1 text-sm text-chrome-neutral-400">{subtitle}</p>
      </div>
      <button
        type="button"
        aria-label={getString("close")}
        onClick={onClose}
        className="grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100"
      >
        <X size={18} />
      </button>
    </div>
  );
}

function progressPercent(progress: DownloadProgress | undefined): number | null {
  if (!progress?.totalBytes || progress.totalBytes <= 0) return null;
  return Math.max(0, Math.min(100, (progress.downloadedBytes / progress.totalBytes) * 100));
}

function statusText(status: DownloadProgress["status"]): string {
  switch (status) {
    case "muxing": return getString("download_muxing");
    case "completed": return getString("download_complete");
    case "failed": return getString("download_failed");
    case "cancelled": return getString("download_cancelled");
    case "paused": return getString("download_paused");
    case "waitingForNetwork": return getString("download_waiting_network");
    case "queued": return getString("download_queued");
    default: return getString("download_downloading_tracks");
  }
}

function StatusIcon({ status }: { status: DownloadProgress["status"] }) {
  if (status === "completed") return <CheckCircle2 className="h-5 w-5 text-[var(--color-primary)]" />;
  if (status === "failed") return <XCircle className="h-5 w-5 text-chrome-red-400" />;
  if (status === "waitingForNetwork") return <WifiOff className="h-5 w-5" />;
  if (status === "paused") return <Pause className="h-5 w-5" />;
  return <Loader2 className="h-5 w-5 animate-spin" />;
}

function DownloadProgressPanel({
  progress,
  onCancel,
  onPause,
  onResume,
  onRetry,
}: {
  progress: DownloadProgress | undefined;
  onCancel: () => void;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
}) {
  const status = progress?.status ?? "queued";
  const percent = progressPercent(progress);
  const terminal = status === "completed" || status === "failed" || status === "cancelled";
  const paused = status === "paused";
  const statusLabel = statusText(status);

  return (
    <div className="mt-6 rounded-xl surface-panel p-4">
      <div className="flex items-center gap-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-container-high text-chrome-neutral-300">
          <StatusIcon status={status} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-chrome-neutral-100">{statusLabel}</div>
          <div className="mt-1 truncate font-mono text-xs text-chrome-neutral-500">
            {progress?.error
              ?? (progress?.totalBytes
                ? `${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)}`
                : progress?.qualityLabel ?? getString("download_preparing"))}
          </div>
        </div>
        {status === "failed" ? (
          <Button variant="ghost" size="sm" onClick={onRetry}>
            <Play size={15} />
            {getString("download_retry")}
          </Button>
        ) : null}
        {!terminal ? (
          <div className="flex items-center gap-1">
            {status !== "muxing" ? (
              <Button variant="ghost" size="sm" onClick={paused ? onResume : onPause}>
                {paused ? <Play size={15} /> : <Pause size={15} />}
                {paused ? getString("download_resume") : getString("download_pause")}
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={onCancel}>
              {getString("download_cancel")}
            </Button>
          </div>
        ) : null}
      </div>
      {!terminal ? (
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-container-high">
          <div
            className={`h-full rounded-full bg-[var(--color-primary)] transition-[width] duration-200 ease-out ${percent == null ? "w-1/3 animate-pulse" : ""}`}
            style={percent == null ? undefined : { width: `${percent}%` }}
          />
        </div>
      ) : null}
      {progress?.error ? (
        <div className="mt-4 rounded-lg border border-chrome-neutral-800 bg-surface-container-high p-3">
          <div className="text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
            {getString("download_failure_reason")}
          </div>
          <p className="mt-2 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-chrome-red-300">
            {progress.error}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function MobileActivityContent({
  progress,
  logs,
  onClose,
  onCopyLogs,
  onCancel,
  onPause,
  onResume,
  onRetry,
}: {
  progress: DownloadProgress | undefined;
  logs: string[];
  onClose: () => void;
  onCopyLogs: () => void;
  onCancel: () => void;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
}) {
  const artwork = useProxiedImageUrl(useDownloadItemArtwork(progress ?? ({} as DownloadProgress)));
  const actions = useDownloadItemActions();
  const status = progress?.status ?? "queued";
  const percent = progressPercent(progress);
  const terminal = status === "completed" || status === "failed" || status === "cancelled";
  const paused = status === "paused";
  const transferDetail = progress?.error
    ?? (joinIsolated(
      [
        progress?.totalBytes ? `${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)}` : progress?.downloadedBytes ? formatBytes(progress.downloadedBytes) : null,
        status === "downloading" ? formatSpeed(progress?.bytesPerSecond) : null,
        status === "downloading" ? formatTimeLeft(progress?.etaSeconds) : null,
      ],
      " · ",
    ) || progress?.qualityLabel || getString("download_preparing"));

  return (
    <>
      <header className="relative grid h-14 shrink-0 place-items-center border-b border-chrome-white/12 bg-surface-container-low/75 px-14 backdrop-blur-xl">
        <h2 className="max-w-full truncate text-[17px] font-bold text-chrome-neutral-100">{getString("download_activity_title")}</h2>
        <button type="button" aria-label={getString("close")} onClick={onClose} className={`absolute end-3 top-2 grid h-10 w-10 place-items-center rounded-full text-chrome-neutral-100 active:scale-95 ${IOS_GLASS_BUTTON}`}>
          <X size={18} />
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overflow-x-hidden px-3.5 py-3.5">
        {progress ? (
          <>
            <div className="flex items-center gap-3 rounded-3xl bg-surface-row p-3">
              <div className={`relative shrink-0 overflow-hidden rounded-2xl bg-surface-container-high ${progress.mediaKind === "music" ? "aspect-square w-14" : "aspect-video w-24"}`}>
                {artwork ? <img src={artwork} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center text-chrome-neutral-400"><Download size={20} /></div>}
              </div>
              <div className="min-w-0 flex-1">
                <p dir="auto" className="line-clamp-2 text-[15px] font-semibold leading-snug text-chrome-neutral-100">{progress.title}</p>
                <p dir="auto" className="mt-0.5 truncate text-xs text-chrome-neutral-400">{joinIsolated([progress.artist, progress.qualityLabel], " · ")}</p>
              </div>
            </div>
            <div className="space-y-3.5 rounded-3xl bg-surface-row p-4">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-container-high text-chrome-neutral-200"><StatusIcon status={status} /></div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-chrome-neutral-100">{statusText(status)}</div>
                  <div className="mt-0.5 truncate font-mono text-xs text-chrome-neutral-400">{transferDetail}</div>
                </div>
                {!terminal && percent != null ? <span className="shrink-0 font-mono text-sm font-bold tabular-nums text-chrome-neutral-100">{Math.round(percent)}%</span> : null}
              </div>
              {!terminal ? (
                <div className="h-2 overflow-hidden rounded-full bg-surface-container-high">
                  <div className={`h-full rounded-full bg-[var(--color-primary)] transition-[width] duration-200 ease-out ${percent == null ? "w-1/3 animate-pulse" : ""}`} style={percent == null ? undefined : { width: `${percent}%` }} />
                </div>
              ) : null}
              {!terminal ? (
                <div className="flex items-center gap-2">
                  {status !== "muxing" ? (
                    <Button variant="secondary" onClick={paused ? onResume : onPause} className="h-10 flex-1 whitespace-nowrap rounded-full">
                      {paused ? <Play size={15} /> : <Pause size={15} />}
                      {paused ? getString("download_resume") : getString("download_pause")}
                    </Button>
                  ) : null}
                  <Button variant="secondary" onClick={onCancel} className="h-10 flex-1 whitespace-nowrap rounded-full text-chrome-red-300">{getString("download_cancel")}</Button>
                </div>
              ) : status === "failed" ? (
                <Button onClick={onRetry} className="h-10 w-full rounded-full"><Play size={15} />{getString("download_retry")}</Button>
              ) : status === "completed" ? (
                <div className="flex items-center gap-2">
                  <Button onClick={() => { actions.play(progress); onClose(); }} className="h-10 flex-1 rounded-full"><Play size={15} />{getString("download_play")}</Button>
                  <Button variant="secondary" onClick={() => actions.reveal(progress)} className="h-10 rounded-full px-4">{getString("download_show_in_folder")}</Button>
                </div>
              ) : null}
              {progress.error ? (
                <div className="rounded-2xl bg-surface-container-high p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-chrome-neutral-400">{getString("download_failure_reason")}</div>
                  <p className="mt-1.5 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-chrome-red-300">{progress.error}</p>
                </div>
              ) : null}
            </div>
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <SectionLabel>{getString("download_failure_logs")}</SectionLabel>
                <button type="button" onClick={onCopyLogs} className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-high px-3 py-1 text-xs font-medium text-chrome-neutral-200 active:scale-95">
                  <Clipboard size={13} />{getString("download_copy_logs")}
                </button>
              </div>
              <div className="max-h-36 overflow-y-auto rounded-3xl bg-surface-row px-4 py-3">
                {logs.length > 0 ? <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-5 text-chrome-neutral-300">{logs.join("\n")}</pre> : <p className="text-xs text-chrome-neutral-500">{getString("download_no_logs")}</p>}
              </div>
            </section>
          </>
        ) : (
          <div className="rounded-3xl bg-surface-row p-4 text-sm text-chrome-neutral-400">{getString("download_activity_missing")}</div>
        )}
      </div>
      <div className="shrink-0 border-t border-chrome-white/10 bg-surface-container-low/80 px-3.5 py-3 backdrop-blur-xl">
        <Button variant="secondary" onClick={onClose} className="h-11 w-full rounded-full">{getString("close")}</Button>
      </div>
    </>
  );
}

export function DownloadActivityDialog({
  id,
  onClose,
  morphId,
}: {
  id: string;
  onClose: () => void;
  morphId: string;
}) {
  const progress = useDownloadStore((state) => state.active[id]);
  const showToast = useUiStore((state) => state.showToast);
  const logs = useDownloadLogs(id, progress?.status);

  const copyLogs = async () => {
    const text = [
      `Flow Desktop download: ${progress?.title ?? id}`,
      `Status: ${progress?.status ?? "unknown"}`,
      `File: ${progress?.filePath ?? "unknown"}`,
      progress?.error ? `Failure: ${progress.error}` : "",
      "",
      ...logs,
    ].filter(Boolean).join("\n");
    if (await copyText(text)) {
      showToast({ variant: "success", message: getString("download_logs_copied") });
    } else {
      showToast({ variant: "error", message: getString("download_logs_copy_failed") });
    }
  };

  if (IS_ADAPTIVE_LAYOUT) {
    return (
      <MorphFrame onClose={onClose} morphId={morphId}>
        <MobileActivityContent
          progress={progress}
          logs={logs}
          onClose={onClose}
          onCopyLogs={() => void copyLogs()}
          onCancel={() => void cancelDownload(id)}
          onPause={() => void pauseDownload(id)}
          onResume={() => void resumeDownload(id)}
          onRetry={() => void retryDownload(id)}
        />
      </MorphFrame>
    );
  }

  if (!progress) {
    return (
      <MorphFrame onClose={onClose} morphId={morphId}>
        <DialogHeader
          icon={<Download size={20} />}
          title={getString("download_activity_title")}
          subtitle={getString("download_activity_missing")}
          onClose={onClose}
        />
      </MorphFrame>
    );
  }

  return (
    <MorphFrame onClose={onClose} morphId={morphId}>
      <DialogHeader
        icon={<Download size={20} />}
        title={progress.title}
        subtitle={progress.qualityLabel}
        onClose={onClose}
      />
      <DownloadProgressPanel
        progress={progress}
        onCancel={() => void cancelDownload(id)}
        onPause={() => void pauseDownload(id)}
        onResume={() => void resumeDownload(id)}
        onRetry={() => void retryDownload(id)}
      />
      <div className="mt-5">
        <div className="flex items-center justify-between gap-3">
          <div className="text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
            {getString("download_failure_logs")}
          </div>
          <Button variant="ghost" size="sm" onClick={() => void copyLogs()}>
            <Clipboard size={14} />
            {getString("download_copy_logs")}
          </Button>
        </div>
        <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-chrome-neutral-800 bg-surface-container-low p-3">
          {logs.length > 0 ? (
            <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-5 text-chrome-neutral-300">
              {logs.join("\n")}
            </pre>
          ) : (
            <p className="text-sm text-chrome-neutral-500">{getString("download_no_logs")}</p>
          )}
        </div>
      </div>
      <div className="mt-5 flex justify-end">
        <Button variant="ghost" onClick={onClose}>{getString("close")}</Button>
      </div>
    </MorphFrame>
  );
}
