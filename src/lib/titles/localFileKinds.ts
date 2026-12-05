/** Containers the Movies & TV player opens from disk (MKV through the remux); the rest go to the local player. */
const TITLE_PLAYER_EXTENSIONS = new Set(["mkv", "mp4", "m4v", "mov", "webm"]);

export function playsInTitlePlayer(fileName: string): boolean {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 && TITLE_PLAYER_EXTENSIONS.has(fileName.slice(dot + 1).toLowerCase());
}
