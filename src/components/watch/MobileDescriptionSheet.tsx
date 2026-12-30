import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, Copy, HardDrive, Wifi, X } from "lucide-react";
import { formatCount } from "../../lib/utils";
import { getString } from "../../lib/i18n/index";
import {
  useActiveVideoPlaybackSource,
  useDownloadedVideoPlaybackMode,
} from "../../lib/downloadedVideoPlayback";
import { useDownloadedVideoRecord } from "../../lib/useDownloads";
import { likeCountLabel } from "../../lib/likeCount";
import { copyText } from "../../lib/clipboard";
import { linkifyPlain, sameWording } from "../../lib/richText";
import { SETTINGS } from "../../lib/settings/schema";
import { useDominantColor, type Rgb } from "../../lib/useDominantColor";
import { useOriginalTitlesEnabled } from "../../lib/useOriginalTitle";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { useNote, useNotesEnabled } from "../../lib/useNotes";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useNotesStore } from "../../store/useNotesStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useUiStore } from "../../store/useUiStore";
import { useVideoBottomPx, useWatchSheetStore } from "../../store/useWatchSheetStore";
import { DescriptionBody } from "./DescriptionBody";
import { DescriptionExtras } from "./DescriptionExtras";
import { DescriptionSummary } from "./DescriptionSummary";
import { DescriptionTags } from "./DescriptionTags";
import type { RydData } from "../../lib/api/foss";
import type { VideoDetails, VideoSummary } from "../../types/video";

function surfaceVariables(tint: Rgb | null): CSSProperties {
  if (!tint) {
    return {
      "--desc-container": "var(--color-surface-container)",
      "--desc-raised": "var(--color-surface-container-high)",
    } as CSSProperties;
  }
  const color = `rgb(${tint.r} ${tint.g} ${tint.b})`;
  return {
    "--desc-container": `color-mix(in srgb, ${color} 14%, var(--color-surface-container))`,
    "--desc-raised": `color-mix(in srgb, ${color} 24%, var(--color-surface-container-high))`,
    "--rich-link": `color-mix(in srgb, ${color} 55%, var(--color-on-surface))`,
  } as CSSProperties;
}

function splitDateLabel(published: string): { top: string; bottom: string } {
  const trimmed = published.trim();
  const yearMatch = /(.*?)[\s,]+(\d{4})$/.exec(trimmed);
  if (yearMatch && yearMatch[1]?.trim()) {
    return { top: yearMatch[1].trim(), bottom: yearMatch[2]! };
  }
  return { top: trimmed || "-", bottom: getString("download_saved_date") };
}

interface MobileDescriptionSheetProps {
  currentVideo: VideoSummary;
  videoData: VideoDetails | null;
  rydData?: RydData | null;
}

/**
 * Compact inline views · date · "...more" trigger directly under the video title on mobile Watch,
 * matching Flow for Android and the official YouTube app.
 */
export function MobileDescriptionTrigger({
  currentVideo,
  videoData,
}: {
  currentVideo: VideoSummary;
  videoData: VideoDetails | null;
}) {
  const openSheet = useWatchSheetStore((s) => s.openSheet);
  const downloadedRecord = useDownloadedVideoRecord(currentVideo.id);
  const [downloadedPlaybackMode] = useDownloadedVideoPlaybackMode();
  const activePlaybackSource = useActiveVideoPlaybackSource(currentVideo.id);
  const playingOffline =
    !!downloadedRecord && (activePlaybackSource ? activePlaybackSource !== "stream" : downloadedPlaybackMode === "offline");
  const viewCount = videoData?.viewCountText || currentVideo.viewCountText || null;
  const relativeDate = videoData?.relativePublishedText || videoData?.publishedText || currentVideo.publishedText || "";
  const viewsText =
    videoData?.isLive && typeof viewCount === "string" && viewCount
      ? viewCount
      : getString("watch_view_count", viewCount ? formatCount(viewCount) : "0");

  return (
    <div className="-mt-1 flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => openSheet("description")}
        className="flex w-full flex-wrap items-baseline gap-x-1.5 text-start text-[13px] leading-snug text-chrome-neutral-400 active:opacity-75"
      >
        <span>{viewsText}</span>
        {relativeDate ? <span>· {relativeDate}</span> : null}
        <span className="font-semibold text-chrome-neutral-100">{getString("description_more")}</span>
      </button>
      {downloadedRecord && (
        <button
          type="button"
          onClick={() => openSheet("settings")}
          className="inline-flex w-fit items-center gap-1.5 rounded-full bg-surface-container-high px-2.5 py-1 text-[12px] font-medium text-chrome-neutral-200 active:opacity-75"
        >
          {playingOffline ? (
            <HardDrive className="h-3.5 w-3.5 shrink-0 text-primary" />
          ) : (
            <Wifi className="h-3.5 w-3.5 shrink-0 text-primary" />
          )}
          <span>
            {getString(
              activePlaybackSource === "offline-fallback"
                ? "ios_player_source_badge_fallback"
                : playingOffline
                  ? "ios_player_source_badge_offline"
                  : "ios_player_source_badge_stream",
            )}
          </span>
        </button>
      )}
    </div>
  );
}

/**
 * Flow Android-style Description sheet anchored directly below the sticky video player.
 * Uses the shared `useWatchSheetStore` so opening Player Settings replaces it cleanly and closing
 * either sheet closes both.
 */
export function MobileDescriptionSheet({ currentVideo, videoData, rydData }: MobileDescriptionSheetProps) {
  const activeSheet = useWatchSheetStore((s) => s.activeSheet);
  const openSheet = useWatchSheetStore((s) => s.openSheet);
  const closeSheet = useWatchSheetStore((s) => s.closeSheet);
  const open = activeSheet === "description";
  const videoBottom = useVideoBottomPx(open);

  const [fullTextOpen, setFullTextOpen] = useState(false);
  const tintEnabled = useAppSettingsStore((s) => s.values[SETTINGS.DESCRIPTION_TINT_ENABLED] !== "false");
  const summariesEnabled = useAppSettingsStore((s) => s.values[SETTINGS.AI_SUMMARIES_ENABLED] === "true");
  const rytdEnabled = useSettingsStore((s) => s.rytdEnabled);
  const thumbnail = useProxiedImageUrl(tintEnabled ? currentVideo.thumbnailUrl ?? videoData?.thumbnailUrl ?? null : null);
  const tint = useDominantColor(thumbnail);
  const originalTitles = useOriginalTitlesEnabled();
  const notesEnabled = useNotesEnabled("Video");
  const existingNote = useNote("Video", currentVideo.id);
  const captions = usePlayerStore((s) => s.captions);

  useEffect(() => {
    setFullTextOpen(false);
  }, [currentVideo.id, open]);

  const rich = videoData?.descriptionRich;
  const value = useMemo(() => {
    const plain = videoData?.description || "";
    return rich && (!originalTitles || sameWording(rich, plain)) ? rich : linkifyPlain(plain);
  }, [originalTitles, rich, videoData?.description]);
  const description = value.text;
  const title = videoData?.title || currentVideo.title;

  const factoids = videoData?.descriptionExtras?.factoids ?? [];
  const likesFactoid = factoids.find((f) => /like/i.test(f.label));
  const likesValue =
    likeCountLabel(rytdEnabled ? rydData : null, videoData?.likeCountText) ||
    (likesFactoid?.hidden ? getString("watch_likes_hidden") : likesFactoid?.value) ||
    "-";
  const rawViews = videoData?.viewCountText || currentVideo.viewCountText || null;
  const cleanedViews = rawViews ? String(rawViews).replace(/\s*[^\d.,KkMmBb]+$/u, "").trim() : "";
  const viewsValue =
    factoids.find((f) => /view|aufruf/i.test(f.label))?.value ||
    (cleanedViews || (rawViews ? String(rawViews) : "-"));
  const publishedText = videoData?.publishedText || currentVideo.publishedText || "";
  const dateFactoid = factoids.length >= 3 ? { top: factoids[2]!.value, bottom: factoids[2]!.label } : splitDateLabel(publishedText);
  const summary = summariesEnabled ? videoData?.descriptionExtras?.summary : null;

  const handleCopy = async () => {
    if (!description) return;
    const copied = await copyText(description);
    useUiStore.getState().showToast({
      variant: copied ? "success" : "error",
      message: getString(copied ? "watch_description_copied" : "watch_description_copy_failed"),
    });
  };

  const handleOpenNote = () => {
    closeSheet();
    const { currentTime } = usePlayerStore.getState();
    useNotesStore.getState().openEditor({
      kind: "Video",
      targetId: currentVideo.id,
      subject: {
        title,
        channelName: videoData?.channelName || currentVideo.channelName || "",
        channelId: videoData?.channelId || currentVideo.channelId || "",
        thumbnailUrl: videoData?.thumbnailUrl || currentVideo.thumbnailUrl || "",
        durationSeconds: videoData?.durationSeconds ?? currentVideo.durationSeconds ?? 0,
        channelAvatarUrl: videoData?.channelAvatarUrl || currentVideo.channelAvatarUrl || "",
      },
      insertAtSeconds: videoData?.isLive || currentVideo.isLive ? undefined : currentTime,
    });
  };


  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="mobile-description-sheet"
          data-flow-overlay="true"
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", damping: 32, stiffness: 360 }}
          style={{
            top: videoBottom > 0 ? `${videoBottom}px` : "35%",
            ...surfaceVariables(tintEnabled ? tint : null),
          }}
          className="fixed inset-x-0 bottom-0 z-[55] flex flex-col overflow-hidden rounded-t-3xl border-t border-outline-soft bg-surface-container shadow-2xl"
        >
          {/* Drag pill handle */}
          <div className="flex shrink-0 justify-center pt-2.5 pb-1">
            <div className="h-1 w-10 rounded-full bg-chrome-neutral-500/70" />
          </div>

          {/* Header: Description on left, Copy + Close on right (no Copy next to stats) */}
          <div className="flex shrink-0 items-center justify-between px-4 pb-3 pt-1">
            <h2 className="text-xl font-bold tracking-tight text-chrome-neutral-100">
              {getString("shorts_description_title")}
            </h2>
            <div className="flex items-center gap-1">
              {description && (
                <button
                  type="button"
                  aria-label={getString("watch_copy_description")}
                  onClick={() => void handleCopy()}
                  className="grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-200 active:bg-surface-container-high"
                >
                  <Copy className="h-5 w-5" />
                </button>
              )}
              <button
                type="button"
                aria-label={getString("close")}
                onClick={closeSheet}
                className="grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-200 active:bg-surface-container-high"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Scrollable sheet body */}
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
            <div className="flex flex-col gap-4">
              <h3 dir="auto" className="text-[17px] font-bold leading-snug text-chrome-neutral-100">
                {title}
              </h3>

              {/* 3 clean stat cards (Likes | Views | Date) with NO Copy button beside them */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--desc-raised)] px-2 py-3.5 text-center">
                  <span className="max-w-full truncate text-base font-bold tabular-nums text-chrome-neutral-100">
                    {likesValue}
                  </span>
                  <span className="mt-0.5 text-xs text-chrome-neutral-400">{getString("shorts_stat_likes")}</span>
                </div>
                <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--desc-raised)] px-2 py-3.5 text-center">
                  <span className="max-w-full truncate text-base font-bold tabular-nums text-chrome-neutral-100">
                    {viewsValue}
                  </span>
                  <span className="mt-0.5 text-xs text-chrome-neutral-400">{getString("shorts_stat_views")}</span>
                </div>
                <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--desc-raised)] px-2 py-3.5 text-center">
                  <span className="max-w-full truncate text-base font-bold tabular-nums text-chrome-neutral-100">
                    {dateFactoid.top}
                  </span>
                  <span className="mt-0.5 text-xs text-chrome-neutral-400">{dateFactoid.bottom}</span>
                </div>
              </div>

              {summary && summary.paragraphs.length > 0 && (
                <div className="rounded-2xl bg-[var(--desc-raised)] p-4">
                  <DescriptionSummary summary={summary} expanded />
                </div>
              )}

              {/* Description text container with See more pill, matching Flow Android */}
              <div className="flex flex-col gap-3 rounded-2xl bg-[var(--desc-raised)] p-4 text-sm">
                {description ? (
                  <>
                    <div className={fullTextOpen ? "" : "max-h-36 overflow-hidden [mask-image:linear-gradient(#000_70%,transparent)]"}>
                      <DescriptionBody value={value} videoId={currentVideo.id} expanded />
                    </div>
                    {!fullTextOpen && description.length > 220 && (
                      <button
                        type="button"
                        onClick={() => setFullTextOpen(true)}
                        className="mt-1 flex h-10 w-full items-center justify-center rounded-full border border-chrome-white/20 text-sm font-semibold text-chrome-neutral-100 active:bg-chrome-white/10"
                      >
                        {getString("watch_show_more")}
                      </button>
                    )}
                  </>
                ) : (
                  <span className="text-chrome-neutral-400">{getString("watch_no_description")}</span>
                )}
              </div>

              {/* Transcript card (matching Flow Android) */}
              {(captions.length > 0 || (videoData?.chapters?.length ?? 0) > 0) && (
                <button
                  type="button"
                  onClick={() => openSheet(captions.length > 0 ? "transcript" : "chapters")}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl bg-[var(--desc-raised)] px-4 py-3.5 text-start active:opacity-80"
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-chrome-neutral-100">
                      {getString("description_transcript")}
                    </div>
                    <div className="mt-0.5 text-xs text-chrome-neutral-400">
                      {getString("description_transcript_summary")}
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-chrome-neutral-400 rtl:rotate-180" />
                </button>
              )}

              {/* Note card (matching Flow Android) */}
              {notesEnabled && (
                <button
                  type="button"
                  onClick={handleOpenNote}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl bg-[var(--desc-raised)] px-4 py-3.5 text-start active:opacity-80"
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-chrome-neutral-100">
                      {getString("note_title")}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-chrome-neutral-400">
                      {existingNote?.text || getString("note_add")}
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-chrome-neutral-400 rtl:rotate-180" />
                </button>
              )}

              {/* Extras (chapters, music, links, mentions, channel) & tags */}
              {fullTextOpen && (
                <div className="flex flex-col gap-4 rounded-2xl bg-[var(--desc-raised)] p-4 text-sm">
                  <DescriptionExtras
                    videoId={currentVideo.id}
                    extras={videoData?.descriptionExtras}
                    hashtags={videoData?.hashtags ?? []}
                    chapterCount={videoData?.chapters?.length ?? 0}
                  />
                  <DescriptionTags tags={videoData?.tags} />
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
