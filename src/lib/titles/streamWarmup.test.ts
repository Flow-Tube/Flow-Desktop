import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ closeStream: vi.fn(), openResolvedStream: vi.fn(), warmStream: vi.fn() }));
vi.mock("../api/mediaExt", () => api);
vi.mock("./bandwidth", () => ({ knownBandwidth: () => 5_000_000 }));

import { dropWarmed, pickKeepingUp, takeWarmed, warmStreamAhead } from "./streamWarmup";

const opened = (token: string) => ({ token, url: "u", kind: "hls", label: "", height: 720, audioLangs: [], subtitles: [] });

describe("stream warm-up", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.closeStream.mockResolvedValue(undefined);
    api.warmStream.mockResolvedValue(undefined);
    api.openResolvedStream.mockImplementation(async (_r: string, id: number) => opened(`t${id}`));
  });

  it("opens once, warms from the start position, and hands the stream to Play", async () => {
    warmStreamAhead("r", 3, 42, 1080);
    warmStreamAhead("r", 3, 42, 1080);
    expect(api.openResolvedStream).toHaveBeenCalledTimes(1);
    const taken = takeWarmed("r", 3)!;
    expect((await taken).token).toBe("t3");
    expect(api.warmStream).toHaveBeenCalledWith("t3", 42, 1080, 5_000_000);
    expect(takeWarmed("r", 3)).toBeNull();
    dropWarmed("r");
    expect(api.closeStream).not.toHaveBeenCalled();
  });

  it("closes what nobody played", async () => {
    warmStreamAhead("r2", 1, 0, 720);
    dropWarmed("r2");
    await vi.waitFor(() => expect(api.closeStream).toHaveBeenCalledWith("t1"));
    expect(takeWarmed("r2", 1)).toBeNull();
  });

  const ranked = (id: number) => ({ id }) as unknown as Parameters<typeof pickKeepingUp>[1][number];
  const pace = (keptUp: boolean) => ({ mediaSecs: 6, tookSecs: keptUp ? 2 : 8, keptUp });

  it("autoplay passes over a match that downloads slower than it plays, one at a time", async () => {
    api.warmStream.mockImplementation(async (token: string) => pace(token !== "t1"));
    const tried: number[] = [];
    const picked = await pickKeepingUp("r3", [ranked(1), ranked(2), ranked(3)], 0, 1080, (s) => tried.push(s.id));
    expect(picked?.id).toBe(2);
    expect(tried).toEqual([1, 2]);
    expect(api.openResolvedStream).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(api.closeStream).toHaveBeenCalledWith("t1"));
    expect(api.closeStream).not.toHaveBeenCalledWith("t2");
    expect(takeWarmed("r3", 2)).not.toBeNull();
  });

  it("plays the best match when none keeps up, and doesn't time what can't be timed", async () => {
    api.warmStream.mockResolvedValue(pace(false));
    expect((await pickKeepingUp("r4", [ranked(1), ranked(2)], 0, 1080))?.id).toBe(1);
    await vi.waitFor(() => expect(api.closeStream).toHaveBeenCalledWith("t2"));
    api.warmStream.mockResolvedValue(null);
    expect((await pickKeepingUp("r5", [ranked(4), ranked(5)], 0, 1080))?.id).toBe(4);
    expect(await pickKeepingUp("r6", [], 0, 1080)).toBeNull();
  });
});
