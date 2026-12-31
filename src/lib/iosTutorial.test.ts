import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  computeTutorialTarget,
  hasSeenTutorial,
  markTutorialSeen,
  resetTutorialSeen,
  shouldAutoStartTutorial,
  TUTORIAL_STEPS,
  useTutorialStore,
} from "./iosTutorial";

describe("iosTutorial", () => {
  beforeEach(() => {
    resetTutorialSeen();
    useTutorialStore.setState({ active: false, stepIndex: 0 });
  });
  afterEach(() => resetTutorialSeen());

  it("computes native top-bar and tab-bar targets in LTR, RTL, and Web DOM", () => {
    const base = { viewportWidth: 390, viewportHeight: 844, topBarHeight: 108, tabBarHeight: 84, isRtl: false };
    expect(computeTutorialTarget("tabs", base)).toEqual({ x: 195, y: 760, direction: "down" });
    const search = computeTutorialTarget("search", base);
    const notifications = computeTutorialTarget("notifications", base);
    const settings = computeTutorialTarget("settings", base);
    const profile = computeTutorialTarget("profile", base);
    expect(search.direction).toBe("up");
    expect(search.x).toBeLessThan(notifications.x);
    expect(notifications.x).toBeLessThan(settings.x);
    expect(settings.x).toBeLessThan(profile.x);
    expect(computeTutorialTarget("profile", { ...base, isRtl: true }).x).toBeLessThan(195);
    expect(
      computeTutorialTarget("search", {
        ...base,
        topBarHeight: 0,
        tabBarHeight: 0,
        domRect: { left: 200, right: 240, top: 10, bottom: 50, width: 40, height: 40 },
      }),
    ).toEqual({ x: 220, y: 50, direction: "up" });
  });

  it("auto-starts only on Home after onboarding when unseen and unobstructed", () => {
    const ready = { pathname: "/", onboardingCompleted: true, tutorialSeen: false, fullMusicOpen: false, videoFullscreen: false, searchActive: false };
    expect(shouldAutoStartTutorial(ready)).toBe(true);
    expect(shouldAutoStartTutorial({ ...ready, onboardingCompleted: false })).toBe(false);
    expect(shouldAutoStartTutorial({ ...ready, tutorialSeen: true })).toBe(false);
    expect(shouldAutoStartTutorial({ ...ready, pathname: "/settings" })).toBe(false);
    expect(shouldAutoStartTutorial({ ...ready, fullMusicOpen: true })).toBe(false);
  });

  it("steps through all controls, marks seen, and supports restart", () => {
    useTutorialStore.getState().start();
    expect(useTutorialStore.getState().active).toBe(true);
    useTutorialStore.getState().next();
    expect(useTutorialStore.getState().stepIndex).toBe(1);
    useTutorialStore.getState().back();
    expect(useTutorialStore.getState().stepIndex).toBe(0);
    for (let i = 0; i < TUTORIAL_STEPS.length; i += 1) useTutorialStore.getState().next();
    expect(useTutorialStore.getState().active).toBe(false);
    expect(hasSeenTutorial()).toBe(true);
    useTutorialStore.getState().start();
    useTutorialStore.getState().skip();
    expect(useTutorialStore.getState().active).toBe(false);
    resetTutorialSeen();
    markTutorialSeen();
    expect(hasSeenTutorial()).toBe(true);
  });
});
