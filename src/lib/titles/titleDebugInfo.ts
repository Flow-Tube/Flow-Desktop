import { formatPlayerTime } from "./playerTime";

type VideoFacts = Pick<HTMLVideoElement, "currentTime" | "duration" | "readyState" | "networkState" | "videoWidth" | "videoHeight">;

export interface TitleDebugInput {
  title: string;
  detail: string | null;
  mediaId: string;
  source: string;
  speed: number;
  video: VideoFacts | null;
}

/**
 * What "Copy debug info" copies from the Movies & TV player. The stream's address stays out: it
 * carries the playback session's token.
 */
export function titleDebugInfo({ title, detail, mediaId, source, speed, video }: TitleDebugInput): string {
  return JSON.stringify(
    {
      title,
      detail,
      mediaId,
      source,
      currentTime: formatPlayerTime(video?.currentTime ?? 0),
      duration: formatPlayerTime(video && Number.isFinite(video.duration) ? video.duration : 0),
      playbackRate: speed,
      readyState: video?.readyState ?? null,
      networkState: video?.networkState ?? null,
      resolution: video ? `${video.videoWidth}x${video.videoHeight}` : null,
    },
    null,
    2,
  );
}
