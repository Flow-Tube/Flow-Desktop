import { describe, expect, it } from "vitest";
import { PAGE_RISE_PX, PAGE_SLIDE_PX, historySlideFromX, pageEnterKeyframes } from "./usePageEnterMotion";

describe("pageEnterKeyframes", () => {
  it("rises and fades for ordinary pages", () => {
    expect(pageEnterKeyframes(true)).toEqual([
      { opacity: 0, transform: `translateY(${PAGE_RISE_PX}px)` },
      { opacity: 1, transform: "none" },
    ]);
  });

  it("only fades when the page must not move", () => {
    const frames = pageEnterKeyframes(false);
    expect(frames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(frames.some((frame) => "transform" in frame)).toBe(false);
  });
});

describe("history slide", () => {
  it("slides a page reached by Back in from the start side, and Forward from the end", () => {
    expect(historySlideFromX(-1, false)).toBe(-PAGE_SLIDE_PX);
    expect(historySlideFromX(1, false)).toBe(PAGE_SLIDE_PX);
    expect(historySlideFromX(-1, true)).toBe(PAGE_SLIDE_PX);
    expect(historySlideFromX(0, false)).toBe(0);
  });

  it("slides sideways instead of rising, and never moves a page that must stay still", () => {
    expect(pageEnterKeyframes(true, -24)[0]).toEqual({ opacity: 0, transform: "translateX(-24px)" });
    expect(pageEnterKeyframes(false, -24)).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });
});
