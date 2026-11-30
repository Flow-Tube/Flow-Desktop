import { describe, expect, it, vi } from "vitest";

vi.mock("hls.js", () => ({ default: { DefaultConfig: { loader: class {} } } }));
vi.mock("dashjs", () => ({}));

import { levelForCap } from "./titleEngines";

describe("levelForCap", () => {
  it("picks the tallest level within the viewer's quality", () => {
    expect(levelForCap([360, 720, 1080, 2160], 1080)).toBe(2);
    expect(levelForCap([1080, 720, 480], 720)).toBe(1);
  });

  it("falls back to the shortest level when every one is taller", () => {
    expect(levelForCap([1080, 720], 480)).toBe(1);
  });

  it("treats a level without a height as the shortest", () => {
    expect(levelForCap([null, 720], 1080)).toBe(1);
  });
});
