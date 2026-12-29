import { IS_MACOS_RUNTIME, IS_MOBILE_RUNTIME } from "../platform";

/**
 * Whether WebAudio hears an element playing `mime`. Apple WebKit (macOS and iOS) plays WebM and
 * Ogg through its own player, which never feeds a MediaElementAudioSourceNode: the node gets
 * silence while the element keeps playing straight to the speakers, so filters and gains in the
 * graph do nothing.
 */
export function webAudioHears(
  mime: string | null,
  appleWebKit = Boolean(IS_MACOS_RUNTIME || IS_MOBILE_RUNTIME),
): boolean {
  return !appleWebKit || mime === null || !/webm|ogg|opus/i.test(mime);
}

