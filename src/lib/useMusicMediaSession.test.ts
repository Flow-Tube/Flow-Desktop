import { describe, expect, it, vi } from "vitest";

import { buildMusicMediaActions } from "./useMusicMediaSession";

function makeDeps() {
  return {
    play: vi.fn(),
    pause: vi.fn(),
    previous: vi.fn(),
    next: vi.fn(),
    seek: vi.fn(),
    seekBy: vi.fn(),
  };
}

describe("buildMusicMediaActions", () => {
  it("omits seekforward/seekbackward on mobile so iOS Lock Screen shows track skip", () => {
    const deps = makeDeps();
    const actions = buildMusicMediaActions(deps, true);

    expect(actions.play).toBeTypeOf("function");
    expect(actions.pause).toBeTypeOf("function");
    expect(actions.stop).toBeTypeOf("function");
    expect(actions.previoustrack).toBeTypeOf("function");
    expect(actions.nexttrack).toBeTypeOf("function");
    expect(actions.seekto).toBeTypeOf("function");
    expect(actions.seekforward).toBeUndefined();
    expect(actions.seekbackward).toBeUndefined();

    actions.nexttrack?.({ action: "nexttrack" });
    actions.previoustrack?.({ action: "previoustrack" });
    actions.seekto?.({ action: "seekto", seekTime: 42 });
    expect(deps.next).toHaveBeenCalledTimes(1);
    expect(deps.previous).toHaveBeenCalledTimes(1);
    expect(deps.seek).toHaveBeenCalledWith(42);
  });

  it("keeps 10s seekforward/seekbackward handlers on desktop", () => {
    const deps = makeDeps();
    const actions = buildMusicMediaActions(deps, false);

    actions.seekforward?.({ action: "seekforward" });
    actions.seekbackward?.({ action: "seekbackward", seekOffset: 15 });
    expect(deps.seekBy).toHaveBeenNthCalledWith(1, 10);
    expect(deps.seekBy).toHaveBeenNthCalledWith(2, -15);
  });
});
