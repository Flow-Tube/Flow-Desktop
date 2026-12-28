import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useLocation } from "react-router-dom";
import {
  AlertCircle,
  Check,
  Disc3,
  Film,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Tag,
  WifiOff,
  X,
} from "lucide-react";

import {
  cancelDownload,
  discardDownload,
  pauseDownload,
  resumeDownload,
  retryDownload,
  type DownloadProgress,
  type DownloadStatus,
} from "../../lib/api/downloads";
import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";
import { formatBytes, formatSpeed, formatTimeLeft } from "../../lib/downloadOptions";
import { getString } from "../../lib/i18n/index";
import { isDownloadDockHidden } from "../../lib/iosDownloadVisibility";
import { useModalDialogOpen, useNativeSearchActive } from "../../lib/nativeGlass";
import { useDownloadConcurrency } from "../../lib/useDownloadConcurrency";
import { useDownloadEvents } from "../../lib/useDownloadEvents";
import { useDownloadItemActions, useDownloadItemArtwork } from "../../lib/useDownloadItem";
import { useMusicPlayerCovers } from "../../lib/useMusicPlayerCovers";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { useCollectionDownloadStore, type CollectionRun } from "../../store/useCollectionDownloadStore";
import { useDownloadStore } from "../../store/useDownloadStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useUiStore } from "../../store/useUiStore";
import { useWatchSheetStore } from "../../store/useWatchSheetStore";
import { DOWNLOAD_SURFACE_SPRING, downloadSurfaceLayoutId } from "./surface";
import {
  DOCK_EXIT,
  DOCK_EXIT_TRANSITION,
  folderOf,
  GroupDockCard,
  IconButton,
  ProgressEdge,
  TextAction,
  useAutoDismiss,
  type DockRow,
  type GroupState,
} from "./DockParts";
import { joinIsolated } from "../../lib/direction";

const RUNNING_STATUSES = new Set<DownloadStatus>(["queued", "downloading", "paused", "waitingForNetwork", "muxing"]);

const isRunning = (item: DownloadProgress) => RUNNING_STATUSES.has(item.status);

function progressFraction(item: DownloadProgress): number | null {
  if (!item.totalBytes || item.totalBytes <= 0) return null;
  return Math.max(0, Math.min(1, item.downloadedBytes / item.totalBytes));
}

function statusBadge(status: DownloadStatus): ReactNode {
  switch (status) {
    case "muxing":
      return <Tag size={14} />;
    case "completed":
      return <Check size={14} />;
    case "failed":
      return <AlertCircle size={14} />;
    case "waitingForNetwork":
      return <WifiOff size={14} />;
    case "paused":
      return <Pause size={14} />;
    default:
      return null;
  }
}

/** The item's thumbnail or cover, with a small badge for states without a percent. */
function DockArtwork({ item, size }: { item: DownloadProgress; size: "card" | "row" | "pill" }) {
  const artwork = useProxiedImageUrl(useDownloadItemArtwork(item));
  const [broken, setBroken] = useState(false);
  const square = item.mediaKind === "music";
  const frame =
    size === "pill"
      ? square ? "w-9 aspect-square rounded-lg" : "w-12 aspect-video rounded-lg"
      : size === "card"
        ? square ? "w-[54px] aspect-square rounded-lg" : "w-24 aspect-video rounded-lg"
        : square ? "w-8 aspect-square rounded-md" : "w-14 aspect-video rounded-md";
  const badge = size === "card" ? statusBadge(item.status) : null;
  return (
    <div className={`relative shrink-0 overflow-hidden bg-surface-container-highest ${frame}`}>
      {artwork && !broken ? (
        <img src={artwork} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />
      ) : (
        <div className="grid h-full w-full place-items-center text-chrome-neutral-500">
          {square ? <Music2 size={size === "card" ? 18 : 14} /> : <Film size={size === "card" ? 18 : 14} />}
        </div>
      )}
      {badge ? (
        <>
          {item.status !== "completed" ? <div className="absolute inset-0 bg-chrome-black/35" /> : null}
          <span className="absolute bottom-1 end-1 grid h-5 w-5 place-items-center rounded-full bg-chrome-black/65 text-chrome-white">
            {badge}
          </span>
        </>
      ) : null}
    </div>
  );
}

/** The second line: what the download is doing now. */
function stageText(item: DownloadProgress): string {
  switch (item.status) {
    case "queued":
      return getString("download_stage_queued");
    case "muxing":
      return getString("download_stage_tagging");
    case "paused":
      return getString("download_paused");
    case "waitingForNetwork":
      return getString("download_waiting_network");
    case "completed":
      return getString("download_stage_saved", folderOf(item.filePath));
    case "failed":
      return item.error ?? getString("download_failed");
    case "cancelled":
      return getString("download_cancelled");
    default:
      return joinIsolated([item.artist, item.qualityLabel], " · ");
  }
}

/** The mono line under a running download: percent, bytes, speed and time left. */
function transferText(item: DownloadProgress): string | null {
  if (item.status !== "downloading") return null;
  const fraction = progressFraction(item);
  const parts = [
    fraction != null ? `${Math.round(fraction * 100)}%` : null,
    item.totalBytes
      ? getString("download_bytes_of", formatBytes(item.downloadedBytes) ?? "0 MB", formatBytes(item.totalBytes))
      : formatBytes(item.downloadedBytes),
    formatSpeed(item.bytesPerSecond),
    formatTimeLeft(item.etaSeconds),
  ];
  return joinIsolated(parts, " · ") || null;
}

function DockCard({
  item,
  onOpen,
  onDismiss,
}: {
  item: DownloadProgress;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const actions = useDownloadItemActions();
  const running = isRunning(item);
  const paused = item.status === "paused";
  const failed = item.status === "failed";
  const done = item.status === "completed" || item.status === "cancelled";
  useAutoDismiss(done, hovered, onDismiss);
  const detail = transferText(item);

  if (IS_ADAPTIVE_LAYOUT) {
    const compactDetail = detail ?? stageText(item);
    return (
      <motion.div
        layoutId={downloadSurfaceLayoutId(item.id)}
        layout
        layoutDependency={`${item.status}:${detail ? 1 : 0}`}
        initial={false}
        exit={{ ...DOCK_EXIT, transition: DOCK_EXIT_TRANSITION }}
        transition={DOWNLOAD_SURFACE_SPRING}
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") onOpen(); }}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        className="relative grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 overflow-hidden rounded-2xl border border-chrome-white/12 bg-surface-container-high/92 px-2.5 py-2 shadow-lg backdrop-blur-xl transition-colors duration-200 active:bg-surface-container-highest"
      >
        <DockArtwork item={item} size="pill" />
        <div className="min-w-0">
          <div dir="auto" className="truncate text-[13px] font-semibold leading-tight text-chrome-neutral-100">{item.title}</div>
          <div className={`mt-0.5 truncate text-[11px] leading-tight ${failed ? "text-chrome-red-300" : detail ? "font-mono text-chrome-neutral-400" : "text-chrome-neutral-400"}`}>{compactDetail}</div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {item.status === "completed" ? (
            <TextAction primary onClick={() => actions.play(item)}><Play size={12} />{getString("download_play")}</TextAction>
          ) : failed ? (
            <TextAction primary onClick={() => void retryDownload(item.id)}><RotateCcw size={12} />{getString("download_retry")}</TextAction>
          ) : running && item.status !== "muxing" ? (
            <IconButton label={paused ? getString("download_resume") : getString("download_pause")} onClick={() => void (paused ? resumeDownload(item.id) : pauseDownload(item.id))}>
              {paused ? <Play size={15} /> : <Pause size={15} />}
            </IconButton>
          ) : null}
          <IconButton label={running ? getString("download_cancel") : failed ? getString("download_discard") : getString("close")} onClick={() => { if (running) void cancelDownload(item.id); else { if (failed) void discardDownload(item.id); onDismiss(); } }}>
            <X size={15} />
          </IconButton>
        </div>
        {running ? <ProgressEdge fraction={item.status === "muxing" ? 1 : progressFraction(item)} muted={item.status !== "downloading"} /> : null}
      </motion.div>
    );
  }

  return (
    <motion.div
      layoutId={downloadSurfaceLayoutId(item.id)}
      layout
      // Progress re-renders this card four times a second. Without a dependency each of those
      // renders measures the layout again; the card only changes shape with these.
      layoutDependency={`${item.status}:${detail ? 1 : 0}`}
      initial={false}
      exit={{ ...DOCK_EXIT, transition: DOCK_EXIT_TRANSITION }}
      transition={DOWNLOAD_SURFACE_SPRING}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") onOpen();
      }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className="relative grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 overflow-hidden rounded-2xl bg-surface-container-high p-2.5 transition-colors duration-200 ease-out hover:bg-surface-container-highest"
    >
      <DockArtwork item={item} size="card" />
      <div className="min-w-0">
        <div dir="auto" className="truncate text-sm font-medium text-chrome-neutral-100">{item.title}</div>
        <div className={`mt-0.5 truncate text-xs ${failed ? "text-chrome-red-300" : "text-chrome-neutral-400"}`}>
          {stageText(item)}
        </div>
        {detail ? <div className="mt-0.5 truncate font-mono text-xs text-chrome-neutral-500">{detail}</div> : null}
        {item.status === "completed" ? (
          <div className="mt-1.5 flex gap-1">
            <TextAction primary onClick={() => actions.play(item)}>
              <Play size={13} />
              {getString("download_play")}
            </TextAction>
            <TextAction onClick={() => actions.reveal(item)}>{getString("download_show_in_folder")}</TextAction>
          </div>
        ) : failed ? (
          <div className="mt-1.5 flex gap-1">
            <TextAction primary onClick={() => void retryDownload(item.id)}>
              <RotateCcw size={13} />
              {getString("download_retry")}
            </TextAction>
            <TextAction onClick={onOpen}>{getString("download_details")}</TextAction>
          </div>
        ) : null}
      </div>
      <div className="flex items-center gap-0.5 self-start">
        {running && item.status !== "muxing" ? (
          <IconButton
            label={paused ? getString("download_resume") : getString("download_pause")}
            onClick={() => void (paused ? resumeDownload(item.id) : pauseDownload(item.id))}
          >
            {paused ? <Play size={15} /> : <Pause size={15} />}
          </IconButton>
        ) : null}
        <IconButton
          label={running ? getString("download_cancel") : failed ? getString("download_discard") : getString("close")}
          onClick={() => {
            if (running) void cancelDownload(item.id);
            else {
              if (failed) void discardDownload(item.id);
              onDismiss();
            }
          }}
        >
          <X size={15} />
        </IconButton>
      </div>
      {running ? (
        <ProgressEdge fraction={item.status === "muxing" ? 1 : progressFraction(item)} muted={item.status !== "downloading"} />
      ) : null}
    </motion.div>
  );
}

/** A YouTube or music download as a batch card row. */
function rowOf(item: DownloadProgress): DockRow {
  const mark = item.status === "completed" ? "done" : item.status === "failed" ? "failed" : item.status === "paused" ? "paused" : null;
  return {
    id: item.id,
    art: <DockArtwork item={item} size="row" />,
    title: item.title,
    running: isRunning(item),
    fraction: progressFraction(item),
    mark,
  };
}

function RunArtwork({ run }: { run: CollectionRun }) {
  const src = useProxiedImageUrl(run.thumbnailUrl);
  const square = run.kind === "album";
  return (
    <div
      className={`shrink-0 overflow-hidden rounded-lg bg-surface-container-highest ${
        square ? "h-10 w-10" : "aspect-video w-[72px]"
      }`}
    >
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        <div className="grid h-full w-full place-items-center text-chrome-neutral-500">
          {square ? <Disc3 size={16} /> : <Film size={16} />}
        </div>
      )}
    </div>
  );
}

function groupSpeed(items: DownloadProgress[]): string | null {
  const total = items.reduce((sum, item) => sum + (item.status === "downloading" ? item.bytesPerSecond ?? 0 : 0), 0);
  return total > 0 ? formatSpeed(total) : null;
}

/** `extra` adds other download rows (Movies & TV) under YouTube's, in the same dock. */
export function DownloadActivity({ extra = null }: { extra?: ReactNode } = {}) {
  const location = useLocation();
  const active = useDownloadStore((state) => state.active);
  const dialog = useDownloadStore((state) => state.dialog);
  const dismissProgress = useDownloadStore((state) => state.dismissProgress);
  const openActivity = useDownloadStore((state) => state.openActivity);
  const runs = useCollectionDownloadStore((state) => state.runs);
  const dismissRun = useCollectionDownloadStore((state) => state.dismissRun);
  const musicFullOpen = useMusicPlayerCovers();
  const videoFullscreen = usePlayerStore((state) => state.isVideoFullscreen);
  const watchSheetOpen = useWatchSheetStore((state) => state.activeSheet !== "none");
  const drawerOpen = useUiStore((state) => state.isWatchSidebarOpen);
  const hasToast = useUiStore((state) => state.toast !== null);
  const searchActive = useNativeSearchActive();
  const modalOpen = useModalDialogOpen(IS_ADAPTIVE_LAYOUT);
  useDownloadEvents();
  useDownloadConcurrency();

  if (
    isDownloadDockHidden({
      adaptive: IS_ADAPTIVE_LAYOUT,
      dialogOpen: dialog !== null,
      musicFullOpen,
      videoFullscreen,
      pathname: location.pathname,
      watchSheetOpen,
      drawerOpen,
      searchActive,
      modalOpen,
      hasToast,
    })
  ) {
    return null;
  }

  const all = Object.values(active);
  const solo = all.filter((item) => item.collectionDbId == null).reverse();

  const runCards = Object.values(runs).map((run) => {
    const items = all.filter((item) => item.collectionDbId === run.dbId);
    const inFlight = items.filter(isRunning);
    let progressSum = run.completed + run.failed;
    for (const item of inFlight) progressSum += progressFraction(item) ?? 0;
    const state: GroupState = run.active ? "running" : run.failed > 0 ? "failed" : "done";
    const kindLabel = getString(run.kind === "album" ? "download_album_label" : "download_playlist_label");
    const counts = getString("download_collection_run_progress", run.completed, run.total);
    const detail = joinIsolated([kindLabel, counts, groupSpeed(items)], " · ");
    return {
      run,
      items: state === "running" ? inFlight : [],
      fraction: run.total > 0 ? Math.min(1, progressSum / run.total) : null,
      state,
      detail,
    };
  });

  const single = solo.length === 1 ? solo[0] : undefined;
  const group = solo.length >= 2 ? solo : [];
  const groupRunning = group.filter(isRunning);
  const groupDone = group.filter((item) => item.status === "completed").length;
  const groupFailed = group.filter((item) => item.status === "failed").length;
  const groupState: GroupState =
    groupRunning.length === 0
      ? groupFailed > 0 ? "failed" : "done"
      : groupRunning.every((item) => item.status === "paused") ? "paused" : "running";
  const groupFraction =
    group.length > 0
      ? group.reduce((sum, item) => sum + (isRunning(item) ? progressFraction(item) ?? 0 : 1), 0) / group.length
      : null;

  const toggleGroupPause = () => {
    const resume = groupState === "paused";
    for (const item of groupRunning) {
      if (resume) {
        if (item.status === "paused") void resumeDownload(item.id);
      } else if (item.status !== "muxing" && item.status !== "paused") {
        void pauseDownload(item.id);
      }
    }
  };

  const containerClass = IS_ADAPTIVE_LAYOUT
    ? "fixed bottom-[max(1.5rem,calc(var(--ios-mini-player-height,var(--ios-tabbar-height,0px))+0.75rem))] inset-x-3 z-40 mx-auto flex max-h-[45vh] w-auto max-w-[390px] flex-col gap-2 overflow-y-auto overflow-x-hidden"
    : "fixed bottom-6 start-6 z-[120] flex max-h-[70vh] w-[380px] max-w-[calc(100vw-3rem)] flex-col gap-2 overflow-y-auto overflow-x-hidden";

  return (
    <div data-docked-bar={IS_ADAPTIVE_LAYOUT ? "" : undefined} className={containerClass}>
      <AnimatePresence initial={false}>
        {runCards.map(({ run, items, fraction, state, detail }) => (
          <GroupDockCard
            key={`run-${run.dbId}`}
            title={run.title}
            detail={detail}
            rows={items.map(rowOf)}
            fraction={fraction}
            state={state}
            artwork={<RunArtwork run={run} />}
            onDismiss={() => dismissRun(run.dbId)}
          />
        ))}
        {group.length > 0 ? (
          <GroupDockCard
            key="queue"
            title={getString("download_group_title", group.length)}
            detail={joinIsolated([getString("download_group_progress", groupDone, group.length), groupSpeed(group)], " · ")}
            rows={group.map(rowOf)}
            fraction={groupFraction}
            state={groupState}
            onTogglePause={toggleGroupPause}
            onCancelAll={() => groupRunning.forEach((item) => void cancelDownload(item.id))}
            onDismiss={() => {
              for (const item of group) {
                if (item.status === "failed") void discardDownload(item.id);
                dismissProgress(item.id);
              }
            }}
          />
        ) : single ? (
          <DockCard
            key={`solo-${single.id}`}
            item={single}
            onOpen={() => openActivity(single.id)}
            onDismiss={() => dismissProgress(single.id)}
          />
        ) : null}
        {extra}
      </AnimatePresence>
    </div>
  );
}
