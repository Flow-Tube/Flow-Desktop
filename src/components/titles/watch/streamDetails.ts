import type { RankedStream } from "../../../lib/api/mediaExt";
import { joinIsolated } from "../../../lib/direction";
import { getString } from "../../../lib/i18n/index";

export function sizeLabel(bytes: number | null): string | null {
  if (!bytes) return null;
  return bytes >= 1e9 ? getString("titles_size_gb", (bytes / 1e9).toFixed(1)) : getString("titles_size_mb", Math.round(bytes / 1e6));
}

/** Quality, format, size and languages of a stream, on one line. */
export function streamDetails(stream: RankedStream): string {
  return joinIsolated([
    stream.height ? getString("titles_quality_height", stream.height) : null,
    stream.kind.toUpperCase(),
    sizeLabel(stream.sizeBytes),
    stream.audioLangs.length > 0 ? stream.audioLangs.map((l) => l.toUpperCase()).join(", ") : null,
    stream.subtitleLangs.length > 0 ? getString("titles_subtitles_langs", stream.subtitleLangs.map((l) => l.toUpperCase()).join(", ")) : null,
    stream.burnedSubLangs.length > 0 ? getString("titles_burned_subs", stream.burnedSubLangs.map((l) => l.toUpperCase()).join(", ")) : null,
  ]);
}

/** Who answered with a stream: the provider, and the video host when one produced it. */
export function streamOrigin(stream: RankedStream): string {
  return stream.host ? joinIsolated([stream.source, stream.host], " · ") : stream.source;
}
