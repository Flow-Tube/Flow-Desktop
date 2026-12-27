import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";

import { HLS_WORKER } from "../../../lib/hlsWorker";
import { hlsProxyLoader } from "../../../lib/hlsProxyLoader";
import { usePageVisible } from "../../../lib/usePageVisible";

/** The loop itself, in a file of its own because it brings hls.js. */
export default function AnimatedArtworkVideo({
  loopUrl,
  onFailed,
  objectPosition,
  running,
}: {
  loopUrl: string;
  onFailed: () => void;
  objectPosition: string;
  running: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [hasFrame, setHasFrame] = useState(false);
  const visible = usePageVisible();

  useEffect(() => {
    setHasFrame(false);
    const video = videoRef.current;
    if (!video) return;
    if (!Hls.isSupported()) {
      video.src = loopUrl;
      return () => {
        video.removeAttribute("src");
        video.load();
      };
    }
    const hls = new Hls({
      ...HLS_WORKER,
      capLevelToPlayerSize: true,
      maxBufferLength: 10,
      backBufferLength: 0,
      loader: hlsProxyLoader(loopUrl) as typeof Hls.DefaultConfig.loader,
    });
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) onFailed();
    });
    hls.loadSource(loopUrl);
    hls.attachMedia(video);
    return () => hls.destroy();
  }, [loopUrl, onFailed]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (visible && running) void video.play().catch(() => undefined);
    else video.pause();
  }, [loopUrl, visible, running]);

  return (
    <video
      ref={videoRef}
      muted
      loop
      autoPlay
      playsInline
      disablePictureInPicture
      aria-hidden="true"
      onPlaying={() => setHasFrame(true)}
      onError={onFailed}
      className={`absolute inset-0 h-full w-full object-cover ${objectPosition} transition-opacity duration-300 ease-out ${hasFrame ? "opacity-100" : "opacity-0"}`}
    />
  );
}
