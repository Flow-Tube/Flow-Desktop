import { useEffect, useRef, useState } from "react";

import { usePageVisible } from "../../../lib/usePageVisible";

/** A video opens on titles or black and is itself by a quarter in. */
const START_SHARE = 0.25;
const CLIP_SECONDS = 20;

/** Part of a music video, silent and over and over, on the cover's place. */
export function MusicVideoLoop({ url }: { url: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [showing, setShowing] = useState(false);
  const visible = usePageVisible();

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (visible) void video.play().catch(() => {});
    else video.pause();
  }, [visible, url]);

  const start = (video: HTMLVideoElement) => (Number.isFinite(video.duration) ? video.duration * START_SHARE : 0);
  return (
    <video
      ref={ref}
      src={url}
      muted
      autoPlay
      playsInline
      disablePictureInPicture
      aria-hidden="true"
      onLoadedMetadata={(event) => {
        event.currentTarget.currentTime = start(event.currentTarget);
      }}
      onTimeUpdate={(event) => {
        const video = event.currentTarget;
        if (video.currentTime > start(video) + CLIP_SECONDS) video.currentTime = start(video);
      }}
      onPlaying={() => setShowing(true)}
      onError={() => setShowing(false)}
      className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ease-out ${showing ? "opacity-100" : "opacity-0"}`}
    />
  );
}
