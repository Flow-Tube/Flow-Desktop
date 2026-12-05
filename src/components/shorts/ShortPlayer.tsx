import { getString } from "../../lib/i18n/index";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { motion } from "framer-motion";
import { Loader2, Volume1, Volume2, VolumeX } from "lucide-react";
import { getReturnYouTubeDislike, type RydData } from "../../lib/api/foss";
import { useShortDetails } from "../../lib/useShortDetails";
import { useVideoComments } from "../../lib/useVideoComments";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { useShortStream } from "../../lib/useShortStream";
import { IS_LINUX_RUNTIME } from "../../lib/platform";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useAmbientSettings } from "../../lib/ambient/useAmbientSettings";
import { AMBIENT_INTENSITY_DEFAULT } from "../../lib/ambient/pipeline";
import { ShortVideoSurface } from "./ShortVideoSurface";
import { ShortMetadata } from "./ShortMetadata";
import { ShortActionBar } from "./ShortActionBar";
import { ShortSidePanel } from "./ShortSidePanel";
import { Slider } from "../ui/Slider";
import { useWheelVolume } from "../../lib/useWheelVolume";
import { useElementSize } from "../../lib/useElementSize";
import { useMediaQuery } from "../../lib/useMediaQuery";
import { SHORT_PANEL_MAX, shortStageLayout } from "../../lib/shortStageLayout";
import type { ShortItem, ShortsPanelState } from "../../types/shorts";

/** The stage's `py-6`, which its measured height includes. */
const STAGE_PADDING_Y = 48;

interface ShortPlayerProps {
  short: ShortItem;
  active: boolean;
  preload: boolean;
  muted: boolean;
  volume: number;
  playbackMode: string;
  autoScrollSeconds: number;
  panelState: ShortsPanelState;
  onRequestPanel: (panel: ShortsPanelState) => void;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onRequestAdvance: () => void;
  onMoreLikeThis: () => void;
  onUnavailable: () => void;
}

export function ShortPlayer({
  short,
  active,
  preload,
  muted,
  volume,
  playbackMode,
  autoScrollSeconds,
  panelState,
  onRequestPanel,
  onToggleMute,
  onVolumeChange,
  onRequestAdvance,
  onMoreLikeThis,
  onUnavailable,
}: ShortPlayerProps) {
  const likeFromSurfaceRef = useRef<() => void>(() => {});
  const [activeRetryToken, setActiveRetryToken] = useState(0);
  const [activeRetryAttempted, setActiveRetryAttempted] = useState(false);
  const thumbnail = useProxiedImageUrl(short.thumbnailUrl);
  const panelOpen = active && panelState !== "none";
  const { details } = useShortDetails(short.id, active);
  const { countText: fetchedCommentCountText } = useVideoComments(active ? short.id : undefined);
  const rytdEnabled = useSettingsStore((s) => s.rytdEnabled);
  const ambient = useAmbientSettings();
  const [rydData, setRydData] = useState<RydData | null>(null);
  const commentCountText = short.commentCountText ?? fetchedCommentCountText;
  const volumeWheelRef = useWheelVolume({ volume, muted, onVolumeChange, onUnmute: onToggleMute });
  const stageRef = useRef<HTMLDivElement>(null);
  const stage = useElementSize(stageRef);
  const wide = useMediaQuery("(width >= 64rem)");
  // An open panel takes width from the row, never height from the video (#856).
  const layout =
    panelOpen && stage.width > 0 ? shortStageLayout(stage.width, stage.height - STAGE_PADDING_Y, wide) : null;
  const panelWidth = layout?.panel ?? SHORT_PANEL_MAX;
  const stageVars = (
    panelOpen
      ? { "--short-panel": `${panelWidth}px`, ...(layout && { "--short-sides": `${layout.sides}px` }) }
      : { "--short-panel": "0px" }
  ) as CSSProperties;

  useEffect(() => {
    if (!active || !rytdEnabled) {
      setRydData(null);
      return;
    }

    let cancelled = false;
    getReturnYouTubeDislike(short.id).then((data) => {
      if (!cancelled) setRydData(data);
    });
    return () => {
      cancelled = true;
    };
  }, [active, rytdEnabled, short.id]);

  useEffect(() => {
    setActiveRetryAttempted(false);
    setActiveRetryToken(0);
  }, [short.id]);

  const {
    dashUrl,
    videoUrl,
    audioUrl,
    audioTracks,
    selectedAudioTrackId,
    selectAudioTrack,
    variants,
    captions,
    selectedQualityId,
    loading,
    unavailable,
    selectQuality,
  } = useShortStream(
    short.id,
    active || preload,
    activeRetryToken,
  );

  // A Short whose stream can't be resolved is skipped so the feed never stalls.
  useEffect(() => {
    if (!active || !unavailable || loading) return;
    if (!activeRetryAttempted) {
      setActiveRetryAttempted(true);
      setActiveRetryToken((value) => value + 1);
      return;
    }
    onUnavailable();
  }, [active, activeRetryAttempted, loading, unavailable, onUnavailable]);

  return (
    <div
      ref={stageRef}
      className="short-stage relative h-full w-full overflow-hidden flex items-end justify-center py-6"
      style={stageVars}
    >
      {ambient.enabled && thumbnail && active && !IS_LINUX_RUNTIME && (
        <img
          src={thumbnail}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover blur-[120px] scale-125 saturate-[1.5] pointer-events-none"
          style={{ opacity: Math.min(1, (ambient.intensity / AMBIENT_INTENSITY_DEFAULT) * 0.5) }}
        />
      )}
      <div className="absolute inset-0 bg-chrome-neutral-950/60 pointer-events-none" />

      <motion.div
        layout={active}
        className={`relative z-10 flex h-full w-full max-w-none flex-row items-end justify-center gap-6 ps-6 lg:gap-8 ${
          panelOpen ? "pe-20" : "pe-6"
        }`}
      >
        {!active ? (
          <div className="mb-4 w-[260px] lg:w-[280px]" />
        ) : layout?.compact ? null : (
          <ShortMetadata
            short={short}
            details={details}
            onOpenDescription={() => onRequestPanel("description")}
          />
        )}

        <motion.div
          layout={active}
          className="short-frame flex shrink-0 flex-row self-center overflow-hidden rounded-2xl bg-chrome-black ring-1 ring-chrome-white/10"
        >
          <div className="short-video relative z-20 h-full shrink-0 bg-chrome-black">
            <ShortVideoSurface
              videoId={short.id}
              dashUrl={active ? dashUrl : null}
              videoUrl={active ? videoUrl : null}
              audioUrl={active ? audioUrl : null}
              audioTracks={audioTracks}
              selectedAudioTrackId={selectedAudioTrackId}
              onSelectAudioTrack={selectAudioTrack}
              onDoubleClickLike={() => likeFromSurfaceRef.current()}
              qualities={variants}
              captions={captions}
              selectedQualityId={selectedQualityId}
              onSelectQuality={selectQuality}
              poster={thumbnail}
              active={active}
              muted={muted}
              volume={volume}
              playbackMode={playbackMode}
              autoScrollSeconds={autoScrollSeconds}
              onRequestAdvance={onRequestAdvance}
              onError={() => {
                console.error(`[shorts] video error ${short.id}`, dashUrl, videoUrl);
                onUnavailable();
              }}
            />

            {active && loading && !dashUrl && !videoUrl && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center">
                <Loader2 className="h-8 w-8 animate-spin text-chrome-white/80" />
              </div>
            )}

            {active && unavailable && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center bg-chrome-black/40">
                <p className="text-sm text-chrome-white/70">{getString('shorts_skipping_unavailable_short')}</p>
              </div>
            )}

            {active && layout?.compact && (
              <ShortMetadata
                short={short}
                details={details}
                onOpenDescription={() => onRequestPanel("description")}
                variant="overlay"
              />
            )}

            {active && (
              <div ref={volumeWheelRef} className="group/volume absolute end-4 top-4 z-20 flex items-center rounded-full bg-chrome-black/55 transition-colors duration-200 ease-out hover:bg-chrome-black/75 hover:pe-3">
                <button
                  type="button"
                  aria-label={muted ? "Unmute" : "Mute"}
                  onClick={onToggleMute}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-chrome-white"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-5 w-5" />
                  ) : volume < 0.55 ? (
                    <Volume1 className="h-5 w-5" />
                  ) : (
                    <Volume2 className="h-5 w-5" />
                  )}
                </button>
                <div className="w-0 overflow-hidden opacity-0 transition-all group-hover/volume:w-24 group-hover/volume:opacity-100">
                  <Slider
                    aria-label={getString('music_volume')}
                    min={0}
                    max={1}
                    step={0.01}
                    value={muted ? 0 : volume}
                    onChange={onVolumeChange}
                  />
                </div>
              </div>
            )}
          </div>

          <motion.div
            layout={active}
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: panelOpen ? panelWidth : 0, opacity: 1 }}
            transition={{ type: "spring", bounce: 0, duration: 0.4 }}
            className={`flex h-full flex-col overflow-hidden bg-surface-container-high ${
              panelOpen ? "border-s border-outline-soft" : ""
            }`}
          >
            {panelOpen && (
              <ShortSidePanel
                short={short}
                details={details}
                rydData={rydData}
                commentCountText={commentCountText}
                panelState={panelState}
                onClose={() => onRequestPanel("none")}
              />
            )}
          </motion.div>
        </motion.div>

        {active ? (
          <ShortActionBar
            short={short}
            details={details}
            rydData={rydData}
            commentCountText={commentCountText}
            panelOpen={panelOpen}
            onRequestPanel={onRequestPanel}
            onRequestAdvance={onRequestAdvance}
            onMoreLikeThis={onMoreLikeThis}
            likeFromSurfaceRef={likeFromSurfaceRef}
          />
        ) : (
          <div className="mb-4 w-[260px] lg:w-[280px]" />
        )}
      </motion.div>
    </div>
  );
}
