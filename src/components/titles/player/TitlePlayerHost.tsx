import { lazy, Suspense } from "react";
import { useTitlesEnabled } from "../../../lib/titles/useTitlesEnabled";
import { useTitlePlayerStore } from "../../../store/useTitlePlayerStore";

const TitlePlayer = lazy(() => import("./TitlePlayer").then((m) => ({ default: m.TitlePlayer })));

/** Shows the Movies & TV player over the app while a title plays. */
export function TitlePlayerHost() {
  const enabled = useTitlesEnabled();
  const playing = useTitlePlayerStore((s) => s.playing);
  if (!enabled || !playing) return null;
  return (
    <Suspense fallback={null}>
      <TitlePlayer key={playing.stream.token} playback={playing} />
    </Suspense>
  );
}
