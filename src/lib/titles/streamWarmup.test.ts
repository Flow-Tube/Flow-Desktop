import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ closeStream: vi.fn(), openResolvedStream: vi.fn(), warmStream: vi.fn() }));
vi.mock("../api/mediaExt", () => api);
vi.mock("./bandwidth", () => ({ knownBandwidth: () => 5_000_000 }));

import { dropWarmed, takeWarmed, warmStreamAhead } from "./streamWarmup";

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
});
