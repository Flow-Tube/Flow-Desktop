import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ resolveStreams: vi.fn(), cancelResolve: vi.fn() }));
vi.mock("../api/mediaExt", () => api);
const warm = vi.hoisted(() => ({ warmStreamAhead: vi.fn(), dropWarmed: vi.fn(), AUTOPLAY_GRACE_MS: 4_000 }));
vi.mock("./streamWarmup", () => warm);

import type { ResolveUpdate } from "../api/mediaExt";
import { letGo, prefetchStreams, takePrefetch } from "./streamPrefetch";
import type { SearchOptions } from "./useSearchOptions";

const options = { maxHeight: 1080, audio: "original", maxSizeGb: 0, myLanguagesOnly: true } as unknown as SearchOptions;
const update = (n: number) => ({ resolveId: "r1", streams: new Array(n).fill(null), done: false }) as unknown as ResolveUpdate;

describe("stream prefetch", () => {
  let send: (u: ResolveUpdate) => void = () => undefined;
  beforeEach(() => {
    vi.resetAllMocks();
    api.cancelResolve.mockResolvedValue(undefined);
    api.resolveStreams.mockImplementation(async (_id: string, _o: unknown, onUpdate: (u: ResolveUpdate) => void) => {
      send = onUpdate;
      return "r1";
    });
  });

  it("hands the running search to Play with what it found so far", async () => {
    const release = prefetchStreams("title:m1", options, 0);
    await Promise.resolve();
    send(update(2));
    const taken = takePrefetch("title:m1", options)!;
    expect([taken.resolveId, taken.update?.streams.length]).toEqual(["r1", 2]);
    const seen: number[] = [];
    taken.listener = (u) => seen.push(u.streams.length);
    send(update(3));
    expect(seen).toEqual([3]);
    // Leaving the page no longer cancels what Play took.
    release();
    expect(api.cancelResolve).not.toHaveBeenCalled();
  });

  it("leaving the page cancels a search nobody took", async () => {
    const release = prefetchStreams("title:m2", options, 0);
    await Promise.resolve();
    release();
    expect(api.cancelResolve).toHaveBeenCalledWith("r1");
    expect(takePrefetch("title:m2", options)).toBeNull();
  });

  it("other options start their own search", async () => {
    prefetchStreams("title:m3", options, 0);
    expect(takePrefetch("title:m3", { ...options, maxHeight: 720 })).toBeNull();
  });

  it("a search let go can be taken again at once, and is cancelled after", async () => {
    vi.useFakeTimers();
    prefetchStreams("title:m4", options, 0);
    await Promise.resolve();
    const taken = takePrefetch("title:m4", options)!;
    letGo("title:m4", options, taken);
    expect(takePrefetch("title:m4", options)).toBe(taken);
    letGo("title:m4", options, taken);
    vi.advanceTimersByTime(1_500);
    expect(api.cancelResolve).toHaveBeenCalledWith("r1");
    expect(takePrefetch("title:m4", options)).toBeNull();
    vi.useRealTimers();
  });

  it("opens the best stream ahead once the search is done, and closes it if left", async () => {
    const release = prefetchStreams("title:m5", options, 30);
    await Promise.resolve();
    send({ resolveId: "r1", streams: [{ id: 7 }], done: true } as unknown as ResolveUpdate);
    expect(warm.warmStreamAhead).toHaveBeenCalledWith("r1", 7, 30, 1080);
    release();
    expect(warm.dropWarmed).toHaveBeenCalledWith("r1");
  });
});
