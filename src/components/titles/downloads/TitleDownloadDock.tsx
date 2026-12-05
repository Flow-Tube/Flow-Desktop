import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Clapperboard, Pause, Play, RotateCcw, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import type { TitleDownloadProgress } from "../../../lib/api/titleDownloads";
import { joinIsolated } from "../../../lib/direction";
import { formatBytes, formatSpeed, formatTimeLeft } from "../../../lib/downloadOptions";
import { getString } from "../../../lib/i18n/index";
import {
  episodeOf,
  isGoing,
  titleDockGroups,
  titleDownloadsPath,
  titleGroupFraction,
  titleGroupState,
  type TitleDockGroup,
} from "../../../lib/titles/titleDockGroups";
import { ownerIdOf } from "../../../lib/titles/diary";
import { jobFraction, useTitleDownloadActions } from "../../../lib/titles/useTitleDownloadState";
import { useProxiedImageUrl } from "../../../lib/useProxiedImageUrl";
import { useTitleDownloadsStore } from "../../../store/useTitleDownloadsStore";
import { useTitleWatchStore } from "../../../store/useTitleWatchStore";
import { savedPlayRequest } from "../../../lib/titles/savedTitles";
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
} from "../../downloads/DockParts";
import { DOWNLOAD_SURFACE_SPRING } from "../../downloads/surface";

const ERROR_TEXT = {
  noStream: "titles_download_error_no_stream",
  blocked: "titles_download_error_blocked",
  network: "titles_download_error_network",
  unsupported: "titles_download_error_unsupported",
  space: "titles_download_error_space",
  disk: "titles_download_error_disk",
} as const;

function episodeShort(job: TitleDownloadProgress): string | null {
  const episode = episodeOf(job);
  return episode ? getString("titles_episode_short", episode[0], episode[1]) : null;
}

/** The second line: what the download is doing now. */
function stageText(job: TitleDownloadProgress): string {
  switch (job.status) {
    case "queued":
      return getString("titles_download_waiting");
    case "searching":
      return getString("titles_sources_searching");
    case "finishing":
      return getString("titles_download_finishing");
    case "paused":
      return job.error === "space" ? getString(ERROR_TEXT.space) : getString("download_paused");
    case "failed":
      return getString(job.error ? ERROR_TEXT[job.error] : "titles_download_error_network");
    default:
      return getString("downloads_downloading");
  }
}

/** The mono line under a running download: percent, bytes, speed and time left, as YouTube's card has. */
function transferText(job: TitleDownloadProgress): string | null {
  if (job.status !== "downloading") return null;
  const fraction = jobFraction(job);
  const left = job.bytesPerSec && job.totalBytes ? (job.totalBytes - job.bytes) / job.bytesPerSec : null;
  return (
    joinIsolated(
      [
        fraction !== null ? `${Math.round(fraction * 100)}%` : null,
        job.totalBytes ? getString("download_bytes_of", formatBytes(job.bytes) ?? "0 MB", formatBytes(job.totalBytes)) : formatBytes(job.bytes),
        formatSpeed(job.bytesPerSec),
        left !== null ? getString("titles_download_left", formatTimeLeft(left) ?? "") : null,
      ],
      " · ",
    ) || null
  );
}

function Poster({ src, size }: { src: string | null; size: "card" | "row" }) {
  const proxied = useProxiedImageUrl(src);
  const [broken, setBroken] = useState(false);
  const frame = size === "card" ? "w-9 rounded-md" : "w-6 rounded";
  return (
    <div className={`grid aspect-[2/3] shrink-0 place-items-center overflow-hidden bg-surface-container-highest text-chrome-neutral-500 ${frame}`}>
      {proxied && !broken ? (
        <img src={proxied} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />
      ) : (
        <Clapperboard size={size === "card" ? 16 : 12} />
      )}
    </div>
  );
}

/** A show card's row mark: the episode's number, since every row would repeat the show's poster. */
function EpisodeMark({ job }: { job: TitleDownloadProgress }) {
  return (
    <div className="grid h-6 min-w-9 shrink-0 place-items-center rounded bg-surface-container-highest px-1 font-mono text-[10.5px] text-chrome-neutral-300">
      {episodeShort(job)}
    </div>
  );
}

function rowOf(job: TitleDownloadProgress, inShow: boolean): DockRow {
  const going = isGoing(job);
  return {
    id: job.id,
    art: inShow ? <EpisodeMark job={job} /> : <Poster src={job.poster} size="row" />,
    title: inShow ? job.episodeName ?? episodeShort(job) ?? job.title : joinIsolated([job.title, job.episodeName], " · "),
    running: going,
    fraction: job.status === "finishing" ? 1 : jobFraction(job),
    mark: job.status === "completed" ? "done" : job.status === "failed" ? "failed" : job.status === "paused" ? "paused" : null,
  };
}

function TitleSoloCard({ job, onOpen, onDismiss }: { job: TitleDownloadProgress; onOpen: () => void; onDismiss: () => void }) {
  const actions = useTitleDownloadActions();
  const watch = useTitleWatchStore((s) => s.watch);
  // The saved list reloads when a download completes; until then there is no file to play or show.
  const saved = useTitleDownloadsStore((s) => (job.status === "completed" ? s.saved.find((title) => title.mediaId === job.mediaId) ?? null : null));
  const [hovered, setHovered] = useState(false);
  const going = isGoing(job);
  const failed = job.status === "failed";
  const paused = job.status === "paused";
  const done = job.status === "completed";
  useAutoDismiss(done, hovered, onDismiss);
  const detail = transferText(job);
  const stage = done ? (saved ? getString("download_stage_saved", folderOf(saved.filePath)) : getString("titles_download_finishing")) : stageText(job);
  return (
    <motion.div
      layout
      layoutDependency={`${job.status}:${detail ? 1 : 0}`}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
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
      className="relative grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 overflow-hidden rounded-2xl bg-surface-container-high p-2.5 transition-colors duration-200 ease-out hover:bg-surface-container-highest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <Poster src={job.poster} size="card" />
      <div className="min-w-0">
        <div dir="auto" className="truncate text-sm font-medium text-chrome-neutral-100">
          {job.title}
          {job.episodeName ? <span className="text-chrome-neutral-400"> · <bdi>{job.episodeName}</bdi></span> : null}
        </div>
        <div className={`mt-0.5 truncate text-xs ${failed ? "text-chrome-red-300" : "text-chrome-neutral-400"}`}>
          {joinIsolated([episodeShort(job), stage], " · ")}
        </div>
        {detail ? <div className="mt-0.5 truncate font-mono text-xs text-chrome-neutral-500">{detail}</div> : null}
        {saved?.available ? (
          <div className="mt-1.5 flex gap-1">
            <TextAction primary onClick={() => watch(savedPlayRequest(saved))}>
              <Play size={13} />
              {getString("download_play")}
            </TextAction>
            <TextAction onClick={() => actions.reveal(saved.mediaId)}>{getString("titles_download_reveal")}</TextAction>
          </div>
        ) : failed ? (
          <div className="mt-1.5 flex gap-1">
            <TextAction primary onClick={() => actions.resume(job.id)}>
              <RotateCcw size={13} />
              {getString("download_retry")}
            </TextAction>
          </div>
        ) : null}
      </div>
      <div className="flex items-center gap-0.5 self-start">
        {going && job.status !== "finishing" ? (
          <IconButton
            label={getString(paused ? "titles_download_resume" : "titles_download_pause")}
            onClick={() => (paused ? actions.resume(job.id) : actions.pause(job.id))}
          >
            {paused ? <Play size={15} /> : <Pause size={15} />}
          </IconButton>
        ) : null}
        <IconButton label={getString(done ? "close" : "titles_download_cancel")} onClick={() => (done ? onDismiss() : actions.cancel(job.id))}>
          <X size={15} />
        </IconButton>
      </div>
      {going ? <ProgressEdge fraction={job.status === "finishing" ? 1 : jobFraction(job)} muted={job.status !== "downloading"} /> : null}
    </motion.div>
  );
}

function TitleGroupCard({ group, onOpen }: { group: Exclude<TitleDockGroup, { kind: "single" }>; onOpen: () => void }) {
  const actions = useTitleDownloadActions();
  const dismiss = useTitleDownloadsStore((s) => s.dismiss);
  const { jobs } = group;
  const state = titleGroupState(jobs);
  const going = jobs.filter(isGoing);
  const done = jobs.filter((job) => job.status === "completed").length;
  const speed = going.reduce((sum, job) => sum + (job.status === "downloading" ? job.bytesPerSec ?? 0 : 0), 0);
  const inShow = group.kind === "show";
  const title = inShow
    ? joinIsolated([group.title, group.season !== null ? getString("titles_season_number", group.season) : null], " · ")
    : getString("download_group_title", jobs.length);
  return (
    <GroupDockCard
      title={title}
      detail={joinIsolated([getString("download_group_progress", done, jobs.length), speed > 0 ? formatSpeed(speed) : null], " · ")}
      rows={jobs.map((job) => rowOf(job, inShow))}
      fraction={titleGroupFraction(jobs)}
      state={state}
      artwork={inShow ? <Poster src={group.poster} size="card" /> : undefined}
      onOpen={onOpen}
      onTogglePause={() => {
        for (const job of going) {
          if (state === "paused") actions.resume(job.id);
          else if (job.status !== "paused" && job.status !== "finishing") actions.pause(job.id);
        }
      }}
      onCancelAll={() => going.forEach((job) => actions.cancel(job.id))}
      onDismiss={() => {
        dismiss(jobs.filter((job) => job.status === "completed").map((job) => job.id));
        jobs.filter((job) => job.status === "failed").forEach((job) => actions.cancel(job.id));
      }}
    />
  );
}

/** Movies & TV downloads in the download dock, under YouTube's and grouped by the same rules. */
export function TitleDownloadDock() {
  const jobs = useTitleDownloadsStore((s) => s.jobs);
  const finished = useTitleDownloadsStore((s) => s.finished);
  const dismiss = useTitleDownloadsStore((s) => s.dismiss);
  const navigate = useNavigate();
  const groups = titleDockGroups([...Object.values(jobs), ...Object.values(finished)]);
  return (
    <AnimatePresence initial={false}>
      {groups.map((group) =>
        group.kind === "single" ? (
          <TitleSoloCard key={`title-${group.job.id}`} job={group.job} onOpen={() => navigate(titleDownloadsPath(ownerIdOf(group.job.mediaId)))} onDismiss={() => dismiss([group.job.id])} />
        ) : (
          <TitleGroupCard
            key={group.kind === "show" ? `title-show-${group.showId}` : "title-batch"}
            group={group}
            onOpen={() => navigate(titleDownloadsPath(group.kind === "show" ? group.showId : null))}
          />
        ),
      )}
    </AnimatePresence>
  );
}
