import { invoke } from "@tauri-apps/api/core";

import { recordPlayerEvent } from "./playerDiagnostics";

const PROBE_TIMEOUT_MS = 6000;

/** The status the server answers a song's link with, or null when it doesn't answer. */
async function statusOf(url: string): Promise<number | null> {
  try {
    const answer = await fetch(url, { headers: { Range: "bytes=0-1" }, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    void answer.body?.cancel();
    return answer.status;
  } catch {
    return null;
  }
}

/**
 * Whether a song WebKit called undecodable has a dead link instead. WebKit says "not supported" of a link
 * the server refuses too, and AAC, which every iPhone decodes, can only have failed for that reason. The
 * client the link came from is then asked last, so that the next one comes from another.
 */
export async function isDeadLink(videoId: string, url: string | null, mimeType: string | null): Promise<boolean> {
  const status = url ? await statusOf(url) : null;
  const refused = status === null || status >= 400;
  const dead = refused || Boolean(mimeType?.startsWith("audio/mp4"));
  recordPlayerEvent(`music link of ${videoId} answers ${status ?? "nothing"}${dead ? ", asking another client" : ""}`);
  if (dead) await invoke("ios_music_link_failed", { videoId }).catch(() => {});
  return dead;
}
