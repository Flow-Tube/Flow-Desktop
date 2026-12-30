import Hls from "hls.js";
import { describe, expect, it } from "vitest";
import { isManifestFailure, manifestReloadDelay } from "./hlsManifestRetry";

describe("isManifestFailure", () => {
  it("covers hls.js's own names for a playlist that never loaded", () => {
    expect(isManifestFailure(Hls.ErrorDetails.MANIFEST_LOAD_ERROR)).toBe(true);
    expect(isManifestFailure(Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT)).toBe(true);
    expect(isManifestFailure(Hls.ErrorDetails.MANIFEST_PARSING_ERROR)).toBe(true);
    expect(isManifestFailure(Hls.ErrorDetails.FRAG_LOAD_ERROR)).toBe(false);
    expect(isManifestFailure(Hls.ErrorDetails.LEVEL_LOAD_ERROR)).toBe(false);
  });
});

describe("manifestReloadDelay", () => {
  it("waits longer each time, three times at most", () => {
    const delays = [0, 1, 2, 3].map((reloads) => manifestReloadDelay({ reloads, elapsedMs: 1200, status: 502 }));
    expect(delays).toEqual([1000, 2000, 4000, null]);
  });

  it("moves on when the server could not be reached in time", () => {
    expect(manifestReloadDelay({ reloads: 0, elapsedMs: 21_000, status: 502 })).toBeNull();
    expect(manifestReloadDelay({ reloads: 0, elapsedMs: 9_100, status: 502 })).toBeNull();
  });

  it("moves on from a refused link, but not from a busy server", () => {
    expect(manifestReloadDelay({ reloads: 0, elapsedMs: 300, status: 403 })).toBeNull();
    expect(manifestReloadDelay({ reloads: 0, elapsedMs: 300, status: 410 })).toBeNull();
    expect(manifestReloadDelay({ reloads: 0, elapsedMs: 300, status: 429 })).toBe(1000);
    expect(manifestReloadDelay({ reloads: 0, elapsedMs: 300 })).toBe(1000);
  });
});
