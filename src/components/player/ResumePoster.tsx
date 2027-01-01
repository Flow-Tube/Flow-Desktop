import { useEffect, useState, type RefObject } from "react";

interface ResumePosterProps {
  poster: string;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** False while the element still belongs to the previous video. */
  sourceReady: boolean;
}

/** The thumbnail over a video that comes back paused, until the frame it stopped on is drawn. */
export function ResumePoster({ poster, videoRef, sourceReady }: ResumePosterProps) {
  const [pictureReady, setPictureReady] = useState(false);
  // Later on, the element may still hold the previous video's picture when its source changes.
  const [readyAtMount] = useState(sourceReady);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !sourceReady || pictureReady) return;
    // Data for the start arrives first, while the seek to the saved position is still under way.
    const check = () => {
      if (!video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) setPictureReady(true);
    };
    if (readyAtMount) check();
    video.addEventListener("loadeddata", check);
    video.addEventListener("seeked", check);
    return () => {
      video.removeEventListener("loadeddata", check);
      video.removeEventListener("seeked", check);
    };
  }, [videoRef, sourceReady, readyAtMount, pictureReady]);

  if (pictureReady) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-[15] bg-chrome-black">
      <img src={poster} alt="" className="absolute inset-0 h-full w-full object-contain" />
    </div>
  );
}
