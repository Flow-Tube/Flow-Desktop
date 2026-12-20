import { afterEach, describe, expect, it, vi } from "vitest";
import type { StreamInfo } from "../types/video";

function makeInfo(id: string): StreamInfo {
  return {
    streamId: id,
    localUrl: `http://127.0.0.1:9/stream/${id}`,
    expiresAt: "",
    variants: [],
    captions: [],
    audioTracks: [],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.doUnmock("./api/youtube");
  vi.resetModules();
  vi.useRealTimers();
});

async function loadModule(getStreamInfo: ReturnType<typeof vi.fn>) {
  vi.resetModules();
  vi.doMock("./api/youtube", () => ({ getStreamInfo }));
  return import("./streamResolution");
}

describe("resolveStreamInfo", () => {
  it("joins an in-flight request instead of opening a second one", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(makeInfo("a"));
    const mod = await loadModule(getStreamInfo);

    const [first, second] = await Promise.all([
      mod.resolveStreamInfo("a"),
      mod.resolveStreamInfo("a"),
    ]);

    expect(getStreamInfo).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
  });

  it("serves a resolved video from cache until it is invalidated", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(makeInfo("a"));
    const mod = await loadModule(getStreamInfo);

    await mod.resolveStreamInfo("a");
    await mod.resolveStreamInfo("a");
    expect(getStreamInfo).toHaveBeenCalledTimes(1);

    mod.invalidateStreamInfo("a");
    await mod.resolveStreamInfo("a");
    expect(getStreamInfo).toHaveBeenCalledTimes(2);
  });

  it("walks a fresh ladder when a hard retry asks for one", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(makeInfo("a"));
    const mod = await loadModule(getStreamInfo);

    await mod.resolveStreamInfo("a");
    await mod.resolveStreamInfo("a", { refresh: true });

    expect(getStreamInfo).toHaveBeenCalledTimes(2);
    expect(getStreamInfo).toHaveBeenLastCalledWith("a", { refresh: true, plainLinks: false });
  });

  it("keeps a timed-out request running so a retry gets its answer for free", async () => {
    vi.useFakeTimers();
    const pending = deferred<StreamInfo>();
    const getStreamInfo = vi.fn().mockReturnValue(pending.promise);
    const mod = await loadModule(getStreamInfo);

    const timedOut = mod.resolveStreamInfo("a", { timeoutMs: 1000 });
    const assertion = expect(timedOut).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(1001);
    await assertion;

    pending.resolve(makeInfo("a"));
    await vi.advanceTimersByTimeAsync(0);

    await expect(mod.resolveStreamInfo("a")).resolves.toEqual(makeInfo("a"));
    expect(getStreamInfo).toHaveBeenCalledTimes(1);
  });
});

describe("prefetchStreamInfo", () => {
  it("runs at most two speculative resolves at a time", async () => {
    let active = 0;
    let maxActive = 0;
    const getStreamInfo = vi.fn().mockImplementation(
      () =>
        new Promise<StreamInfo>((resolve) => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          setTimeout(() => {
            active -= 1;
            resolve(makeInfo("x"));
          }, 5);
        }),
    );
    const mod = await loadModule(getStreamInfo);

    for (const id of ["a", "b", "c", "d"]) mod.prefetchStreamInfo(id);
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(maxActive).toBeLessThanOrEqual(2);
  });

  it("is free for a video the player then asks for", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(makeInfo("a"));
    const mod = await loadModule(getStreamInfo);

    mod.prefetchStreamInfo("a");
    await mod.resolveStreamInfo("a");

    expect(getStreamInfo).toHaveBeenCalledTimes(1);
  });

  it("swallows a failed prefetch and lets the real resolve report the error", async () => {
    const getStreamInfo = vi.fn().mockRejectedValue(new Error("age-restricted"));
    const mod = await loadModule(getStreamInfo);

    mod.prefetchStreamInfo("a");
    await new Promise((resolve) => setTimeout(resolve, 0));

    await expect(mod.resolveStreamInfo("a")).rejects.toThrow(/age-restricted/);
  });

  it("asks as background work, which a network block holds", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(makeInfo("a"));
    const mod = await loadModule(getStreamInfo);

    mod.prefetchStreamInfo("a");
    await mod.resolveStreamInfo("a");

    expect(getStreamInfo).toHaveBeenCalledWith("a", { background: true, plainLinks: false });
  });

  it("still asks once for the player when a joined prefetch was held", async () => {
    const held = deferred<StreamInfo>();
    const getStreamInfo = vi
      .fn()
      .mockReturnValueOnce(held.promise)
      .mockResolvedValueOnce(makeInfo("a"));
    const mod = await loadModule(getStreamInfo);

    mod.prefetchStreamInfo("a");
    const play = mod.resolveStreamInfo("a");
    held.reject({ kind: "networkWall", message: "player: Google flagged unusual traffic from this network" });

    await expect(play).resolves.toEqual(makeInfo("a"));
    expect(getStreamInfo).toHaveBeenCalledTimes(2);
    expect(getStreamInfo).toHaveBeenLastCalledWith("a", { background: false, plainLinks: false });
  });

  it("passes on any other failure of a joined prefetch", async () => {
    const failed = deferred<StreamInfo>();
    const getStreamInfo = vi.fn().mockReturnValueOnce(failed.promise);
    const mod = await loadModule(getStreamInfo);

    mod.prefetchStreamInfo("a");
    const play = mod.resolveStreamInfo("a");
    failed.reject({ kind: "ageRestricted", message: "Sign in to confirm your age" });

    await expect(play).rejects.toMatchObject({ kind: "ageRestricted" });
    expect(getStreamInfo).toHaveBeenCalledTimes(1);
  });
});

describe("cross-window stream priming", () => {
  it("lets an adopted resolve serve the player without re-resolving", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(makeInfo("fresh"));
    const mod = await loadModule(getStreamInfo);

    const inherited = makeInfo("inherited");
    mod.primeStreamInfo("a", inherited, Date.now());

    await expect(mod.resolveStreamInfo("a")).resolves.toBe(inherited);
    expect(getStreamInfo).not.toHaveBeenCalled();
  });

  it("keeps the original age so an inherited resolve is not revived past its TTL", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(makeInfo("fresh"));
    const mod = await loadModule(getStreamInfo);

    // Older than the reuse window: adopting it would hand the player a proxy
    // session that may already be gone.
    mod.primeStreamInfo("a", makeInfo("stale"), Date.now() - 10 * 60_000);

    await mod.resolveStreamInfo("a");
    expect(getStreamInfo).toHaveBeenCalledTimes(1);
  });

  it("exposes a cached entry with its age so it can be handed to another window", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(makeInfo("a"));
    const mod = await loadModule(getStreamInfo);

    expect(mod.readStreamInfoEntry("a")).toBeNull();
    const resolved = await mod.resolveStreamInfo("a");

    const entry = mod.readStreamInfoEntry("a");
    expect(entry?.info).toBe(resolved);
    expect(entry?.resolvedAt).toBeTypeOf("number");
  });
});

describe("a picked stream client", () => {
  async function loadWithClient(client: string) {
    const getStreamInfo = vi.fn().mockImplementation((id: string) => Promise.resolve(makeInfo(id)));
    const mod = await loadModule(getStreamInfo);
    const { useAppSettingsStore } = await import("../store/useAppSettingsStore");
    const pick = (value: string) =>
      useAppSettingsStore.setState((s) => ({ values: { ...s.values, stream_client: value } }));
    pick(client);
    return { mod, getStreamInfo, pick };
  }

  it("asks again once another client is picked", async () => {
    const { mod, getStreamInfo, pick } = await loadWithClient("automatic");
    await mod.resolveStreamInfo("a");
    pick("tv");
    await mod.resolveStreamInfo("a");
    expect(getStreamInfo).toHaveBeenCalledTimes(2);
  });

  it("keeps a web client's answer from a surface that plays plain links", async () => {
    const { mod, getStreamInfo } = await loadWithClient("web");
    await mod.resolveStreamInfo("a");
    await mod.resolveStreamInfo("a", { plainLinks: true });
    expect(getStreamInfo).toHaveBeenLastCalledWith("a", { background: false, plainLinks: true });
    mod.invalidateStreamInfo("a");
    await mod.resolveStreamInfo("a", { plainLinks: true });
    expect(getStreamInfo).toHaveBeenCalledTimes(3);
  });

  it("shares one answer between surfaces for any other client", async () => {
    const { mod, getStreamInfo } = await loadWithClient("tv");
    await mod.resolveStreamInfo("a", { plainLinks: true });
    await mod.resolveStreamInfo("a");
    expect(getStreamInfo).toHaveBeenCalledTimes(1);
  });

  it("plays a handed over stream whichever client this window has picked", async () => {
    const { mod, getStreamInfo, pick } = await loadWithClient("automatic");
    mod.primeStreamInfo("a", makeInfo("a"), Date.now());
    pick("web");
    await mod.resolveStreamInfo("a");
    expect(getStreamInfo).not.toHaveBeenCalled();
    expect(mod.readStreamInfoEntry("a")?.info.streamId).toBe("a");
  });
});
