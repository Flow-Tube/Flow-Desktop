import { afterEach, describe, expect, it } from "vitest";
import { BOTTOM_INSET_VAR, releaseBottomSpace, reserveBottomSpace, restingSpace } from "./bottomChrome";

const inset = () => document.documentElement.style.getPropertyValue(BOTTOM_INSET_VAR);

describe("bottomChrome", () => {
  const music = Symbol("music");
  const remote = Symbol("remote");

  afterEach(() => {
    releaseBottomSpace(music);
    releaseBottomSpace(remote);
  });

  it("reserves the bar's space plus Android's 16 px gap", () => {
    reserveBottomSpace(music, 88);
    expect(inset()).toBe("104px");
  });

  it("follows the tallest bar and frees the space when the last one goes", () => {
    reserveBottomSpace(music, 88);
    reserveBottomSpace(remote, 96);
    expect(inset()).toBe("112px");
    releaseBottomSpace(remote);
    expect(inset()).toBe("104px");
    releaseBottomSpace(music);
    expect(inset()).toBe("0px");
  });

  it("measures a bar by its layout height and bottom offset", () => {
    const bar = document.createElement("div");
    bar.style.bottom = "24px";
    Object.defineProperty(bar, "offsetHeight", { value: 64 });
    document.body.append(bar);
    expect(restingSpace(bar)).toBe(88);
    bar.remove();
  });
});
