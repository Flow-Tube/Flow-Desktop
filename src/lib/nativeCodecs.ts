import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";

import type { VideoCodecFamily } from "./codecHealth";
import { isNativeGlassEnabled } from "./nativeGlass";

export type CodecSupport = Record<VideoCodecFamily, boolean>;

/** What every iPhone decodes; stands until the device has answered, or when it doesn't. */
const H264_ONLY: CodecSupport = { h264: true, vp9: false, av1: false };

let support = H264_ONLY;
let asked: Promise<CodecSupport> | null = null;
const listeners = new Set<() => void>();

/**
 * Asks iOS once which codecs AVPlayer decodes here (src-tauri/src/ios_device.rs). The web view can't
 * tell: an iPhone has no `MediaSource` to ask.
 */
export function loadNativeCodecs(): Promise<CodecSupport> {
  asked ??= invoke<CodecSupport>("native_supported_video_codecs")
    .then((answer) => {
      support = { ...answer, h264: true };
      listeners.forEach((listener) => listener());
      return support;
    })
    .catch(() => support);
  return asked;
}

/** The device's codecs on iOS, or null elsewhere, where the browser answers. */
export function nativeCodecSupport(): CodecSupport | null {
  return isNativeGlassEnabled() ? support : null;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The device's codecs, for a component that is on screen before iOS has answered. */
export function useNativeCodecSupport(): CodecSupport {
  return useSyncExternalStore(subscribe, () => support);
}

if (isNativeGlassEnabled()) void loadNativeCodecs();
