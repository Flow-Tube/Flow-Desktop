import { create } from "zustand";

/**
 * Whether the user made the whole window fullscreen (F11, #931). The video player reads it so a
 * video leaving fullscreen returns to the fullscreen window instead of a windowed one.
 */
interface WindowFullscreenState {
  appFullscreen: boolean;
  setAppFullscreen: (fullscreen: boolean) => void;
}

export const useWindowFullscreenStore = create<WindowFullscreenState>((set) => ({
  appFullscreen: false,
  setAppFullscreen: (appFullscreen) => set({ appFullscreen }),
}));
