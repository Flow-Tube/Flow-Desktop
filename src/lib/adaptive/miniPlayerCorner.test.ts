import { describe, expect, it } from "vitest";
import { adaptiveMiniWidthPx } from "./miniPlayerCorner";

describe("adaptiveMiniWidthPx", () => {
  it("keeps phone portrait mini player compact so it can snap between corners", () => {
    expect(adaptiveMiniWidthPx("small", 393, 852)).toBe(176);
    expect(adaptiveMiniWidthPx("medium", 393, 852)).toBe(212);
    expect(adaptiveMiniWidthPx("large", 393, 852)).toBe(244);
    expect(adaptiveMiniWidthPx(undefined, 393, 852)).toBe(212);
  });

  it("caps landscape phone mini player by viewport height as well as width", () => {
    const w = adaptiveMiniWidthPx("medium", 852, 393);
    expect(w).toBeLessThanOrEqual(300);
    expect(w).toBeGreaterThanOrEqual(180);
  });

  it("keeps tablet mini player reasonable on iPad", () => {
    expect(adaptiveMiniWidthPx("medium", 1024, 768)).toBe(420);
    expect(adaptiveMiniWidthPx("large", 1024, 768)).toBe(461);
  });
});
