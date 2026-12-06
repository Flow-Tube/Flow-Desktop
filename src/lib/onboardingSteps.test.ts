import { describe, expect, it } from "vitest";
import { onboardingProgress, onboardingSteps } from "./onboardingSteps";

describe("onboarding steps", () => {
  it("runs from Language to Ready, with Artists and Alerts between", () => {
    expect(onboardingSteps(false, true)).toEqual(["language", "interests", "channels", "artists", "alerts", "import", "ready"]);
  });

  it("leaves Language to Default, since every profile shares it", () => {
    expect(onboardingSteps(false, false)).toEqual(["interests", "channels", "artists", "alerts", "import", "ready"]);
  });

  it("skips Import for a profile that copied subscriptions", () => {
    expect(onboardingSteps(true, false)).not.toContain("import");
  });

  it("counts only the steps between the bookends", () => {
    const steps = onboardingSteps(false, false);
    expect(onboardingProgress(steps, "ready")).toBeNull();
    expect(onboardingProgress(steps, "interests")).toBe(20);
    expect(onboardingProgress(steps, "import")).toBe(100);
    expect(onboardingProgress(onboardingSteps(false, true), "language")).toBeCloseTo(100 / 6);
  });
});
