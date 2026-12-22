import { useContext, useMemo, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { DISPLAY_H, DISPLAY_W, type AmbientLook } from "../../lib/ambient/pipeline";
import { useAmbientFrame } from "../../lib/ambient/useAmbientFrame";
import { useTheme } from "../../lib/useTheme";
import { AmbientGlowHostContext } from "./ambientGlowHost";

interface AmbientGlowProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  intensity: number;
  /** Spreads past the player onto the page; otherwise it only fills the player's own bars. */
  spread: boolean;
}

export function AmbientGlow(props: AmbientGlowProps) {
  const host = useContext(AmbientGlowHostContext);
  // A glow that spreads onto the page goes to the Watch page's layer under the text, when there
  // is one. Moving between the two remounts the layer, so its frame loop draws on the new canvas.
  const glow = <GlowLayer {...props} />;
  return props.spread && host ? createPortal(glow, host) : glow;
}

/** The small canvas is scaled up by the browser, and that bilinear upscale is the blur. */
function GlowLayer({ videoRef, intensity, spread }: AmbientGlowProps) {
  const { variant } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const look = useMemo<AmbientLook>(
    () => ({ variant: variant === "light" ? "light" : "dark", intensity }),
    [variant, intensity],
  );
  useAmbientFrame(videoRef, canvasRef, look);

  return (
    <div
      aria-hidden="true"
      data-player-ambient
      className={`pointer-events-none absolute z-0 ${spread ? "ambient-glow-spread" : "inset-0 overflow-hidden"}`}
    >
      <canvas ref={canvasRef} width={DISPLAY_W} height={DISPLAY_H} className="block h-full w-full" />
    </div>
  );
}
