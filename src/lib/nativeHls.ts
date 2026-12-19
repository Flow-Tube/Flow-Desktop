/**
 * An iPhone's web view has no `MediaSource` (only `ManagedMediaSource`, which hls.js uses but dash.js
 * and the source picker don't), so without HLS the player fell back to a video-only file plus a
 * separate `<audio>`: slow to start, stalling after a seek. There the player takes the HLS playlist
 * (YouTube's, or the one src-tauri/src/ios_hls.rs builds) before the direct files. A web view old
 * enough to lack `ManagedMediaSource` too (before iOS 17.1) plays the playlist in the `<video>` itself.
 */
export const PREFERS_HLS =
  typeof window !== "undefined" &&
  typeof window.MediaSource === "undefined" &&
  document.createElement("video").canPlayType("application/vnd.apple.mpegurl") !== "";
