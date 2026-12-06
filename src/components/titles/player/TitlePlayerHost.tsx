import { useTitlesEnabled } from "../../../lib/titles/useTitlesEnabled";
import { useTitlePlayerStore } from "../../../store/useTitlePlayerStore";
import { TitlePlayer } from "./TitlePlayer";

/** Shows the Movies & TV player over the app while a title plays. */
export function TitlePlayerHost() {
  const enabled = useTitlesEnabled();
  const playing = useTitlePlayerStore((s) => s.playing);
  if (!enabled || !playing) return null;
  return <TitlePlayer key={playing.stream.token} playback={playing} />;
}
