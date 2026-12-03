import { afterEach, describe, expect, it, vi } from "vitest";

import { PAGE_PANE_ID } from "./swipeBadge";

const platform = vi.hoisted(() => ({ IS_LINUX_RUNTIME: false }));
vi.mock("../platform", () => platform);

const { PAGE_FOLLOW_PX, createPageFollow, pageFollowShift } = await import("./pageFollow");

function pane(): HTMLElement {
  const element = document.createElement("main");
  element.id = PAGE_PANE_ID;
  document.body.append(element);
  return element;
}

describe("page follow", () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.documentElement.dir = "";
  });

  it("moves less and less and never past its limit", () => {
    expect(pageFollowShift(0)).toBe(0);
    const atLine = pageFollowShift(1);
    expect(atLine).toBeGreaterThan(15);
    expect(pageFollowShift(4)).toBeGreaterThan(atLine);
    expect(pageFollowShift(4)).toBeLessThan(PAGE_FOLLOW_PX);
  });

  it("leans the page toward the fingers, mirrored in right-to-left", () => {
    const main = pane();
    const follow = createPageFollow();
    follow.update(-1, 1);
    expect(main.style.transform).toMatch(/^translateX\(\d/);
    follow.end("cancel");
    document.documentElement.dir = "rtl";
    follow.update(-1, 1);
    expect(main.style.transform).toMatch(/^translateX\(-\d/);
  });

  it("lets go of the page when the swipe ends", () => {
    const main = pane();
    const follow = createPageFollow();
    follow.update(1, 0.5);
    expect(main.style.willChange).toBe("transform");
    follow.end("commit");
    expect(main.style.transform).toBe("");
    expect(main.style.willChange).toBe("");
  });
});

describe("page follow on Linux", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.resetModules();
  });

  it("leaves the page where it is", async () => {
    vi.resetModules();
    vi.doMock("../platform", () => ({ IS_LINUX_RUNTIME: true }));
    const linux = await import("./pageFollow");
    const main = pane();
    const follow = linux.createPageFollow();
    follow.update(-1, 1);
    expect(main.style.transform).toBe("");
  });
});
