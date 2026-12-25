import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";

import { FEED_AUTOPLAY_ATTR, useFeedAutoplayStore } from "../../lib/feedAutoplay";
import { getString } from "../../lib/i18n/index";
import { notePreviewPosition } from "../../lib/inlinePreviewHandoff";
import { SETTINGS } from "../../lib/settings/schema";
import { resolveStreamInfo } from "../../lib/streamResolution";
import { useBoolPref } from "../../lib/usePreference";

/** A card's video, playing over its thumbnail while the feed rests on it. */
export function FeedAutoplayVideo({ videoId }: { videoId: string }) {
  const [enabled] = useBoolPref(SETTINGS.HOME_AUTOPLAY);
  const playing = useFeedAutoplayStore((state) => state.videoId === videoId);
  if (!enabled) return null;
  return (
    <span {...{ [FEED_AUTOPLAY_ATTR]: videoId }} className="pointer-events-none absolute inset-0 block">
      {playing && <Playing videoId={videoId} />}
    </span>
  );
}

function Playing({ videoId }: { videoId: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const muted = useFeedAutoplayStore((state) => state.muted);
  const [url, setUrl] = useState<string | null>(null);
  const [showing, setShowing] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let current = true;
    resolveStreamInfo(videoId).then(
      (info) => current && !info.isLive && setUrl(info.hlsManifestUrl ?? null),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [videoId]);

  // iOS keeps loading a video that only left the page.
  useEffect(() => {
    const video = ref.current;
    if (!url || !video) return;
    return () => {
      video.removeAttribute("src");
      video.load();
    };
  }, [url]);

  if (!url) return null;
  return (
    <>
      <video
        ref={ref}
        src={url}
        muted={muted}
        autoPlay
        loop
        playsInline
        disablePictureInPicture
        aria-hidden="true"
        onPlaying={() => setShowing(true)}
        onError={() => setUrl(null)}
        onTimeUpdate={(event) => {
          const { currentTime, duration } = event.currentTarget;
          setProgress(duration > 0 ? currentTime / duration : 0);
          // A tap opens the video where the card has got to.
          notePreviewPosition(videoId, currentTime);
        }}
        className={`absolute inset-0 h-full w-full bg-chrome-black object-contain transition-opacity duration-300 ease-out ${showing ? "opacity-100" : "opacity-0"}`}
      />
      {showing && (
        <>
          <button
            type="button"
            aria-label={getString(muted ? "ios_feed_unmute" : "ios_feed_mute")}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              useFeedAutoplayStore.setState({ muted: !muted });
            }}
            className="pointer-events-auto absolute end-2 top-2 grid h-10 w-10 place-items-center rounded-full bg-chrome-black/60 text-chrome-white"
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-chrome-white/30">
            <span className="block h-full origin-left bg-primary rtl:origin-right" style={{ transform: `scaleX(${progress})` }} />
          </span>
        </>
      )}
    </>
  );
}
