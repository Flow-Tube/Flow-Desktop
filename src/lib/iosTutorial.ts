import { create } from "zustand";
import { profileStorage } from "./storage/profileStorage";

export type TutorialStepId = "tabs" | "search" | "notifications" | "settings" | "profile";

export const TUTORIAL_STEPS: readonly TutorialStepId[] = ["tabs", "search", "notifications", "settings", "profile"];

const SEEN_STORAGE_KEY = "flow_ios_tutorial_seen_v1";

/** Center offset from trailing edge in `top_bar.rs` (12pt margin + 6pt pad + 4x40pt buttons). */
const TOP_BAR_TRAILING_CENTER: Record<Exclude<TutorialStepId, "tabs">, number> = {
  profile: 38,
  settings: 78,
  notifications: 118,
  search: 158,
};

export interface TutorialTargetPoint {
  x: number;
  y: number;
  direction: "up" | "down";
}

export interface TutorialGeometryInput {
  viewportWidth: number;
  viewportHeight: number;
  topBarHeight: number;
  tabBarHeight: number;
  isRtl: boolean;
  domRect?: { left: number; right: number; top: number; bottom: number; width: number; height: number } | null;
}

export function computeTutorialTarget(step: TutorialStepId, input: TutorialGeometryInput): TutorialTargetPoint {
  const { viewportWidth, viewportHeight, topBarHeight, tabBarHeight, isRtl, domRect } = input;
  if (domRect && domRect.width > 0 && domRect.height > 0) {
    const x = Math.round(domRect.left + domRect.width / 2);
    return step === "tabs"
      ? { x, y: Math.round(domRect.top), direction: "down" }
      : { x, y: Math.round(domRect.bottom), direction: "up" };
  }
  if (step === "tabs") {
    return {
      x: Math.round(viewportWidth / 2),
      y: Math.max(0, Math.round(viewportHeight - (tabBarHeight > 0 ? tabBarHeight : 84))),
      direction: "down",
    };
  }
  const offset = TOP_BAR_TRAILING_CENTER[step];
  return {
    x: isRtl ? Math.round(offset) : Math.round(Math.max(16, viewportWidth - offset)),
    y: Math.max(16, Math.round((topBarHeight > 0 ? topBarHeight : 104) - 4)),
    direction: "up",
  };
}

export interface AutoStartInput {
  pathname: string;
  onboardingCompleted: boolean;
  tutorialSeen: boolean;
  fullMusicOpen: boolean;
  videoFullscreen: boolean;
  searchActive: boolean;
}

export const shouldAutoStartTutorial = (i: AutoStartInput): boolean =>
  i.pathname === "/" && i.onboardingCompleted && !i.tutorialSeen && !i.fullMusicOpen && !i.videoFullscreen && !i.searchActive;

export const hasSeenTutorial = (): boolean => {
  try {
    return profileStorage.getItem(SEEN_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const markTutorialSeen = (): void => {
  try {
    profileStorage.setItem(SEEN_STORAGE_KEY, "true");
  } catch {
    /* ignore */
  }
};

export const resetTutorialSeen = (): void => {
  try {
    profileStorage.removeItem(SEEN_STORAGE_KEY);
  } catch {
    /* ignore */
  }
};

interface TutorialStoreState {
  active: boolean;
  stepIndex: number;
  start: () => void;
  next: () => void;
  back: () => void;
  skip: () => void;
}

export const useTutorialStore = create<TutorialStoreState>((set, get) => ({
  active: false,
  stepIndex: 0,
  start: () => set({ active: true, stepIndex: 0 }),
  next: () => {
    const nextIndex = get().stepIndex + 1;
    if (nextIndex >= TUTORIAL_STEPS.length) {
      markTutorialSeen();
      set({ active: false, stepIndex: 0 });
    } else {
      set({ stepIndex: nextIndex });
    }
  },
  back: () => set((state) => ({ stepIndex: Math.max(0, state.stepIndex - 1) })),
  skip: () => {
    markTutorialSeen();
    set({ active: false, stepIndex: 0 });
  },
}));
