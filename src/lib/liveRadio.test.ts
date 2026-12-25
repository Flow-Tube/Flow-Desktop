import { describe, expect, it, vi } from "vitest";

import type { SongItem } from "../types/music";

const source = vi.hoisted(() => ({ mimeType: "" }));
vi.mock("./musicStreamResolution", () => ({ lastMusicStreamSource: () => ({ usedClient: "VISIONOS", itag: 0, ...source }) }));

import { isOnAir } from "./liveRadio";

const radio = { id: "radio", title: "Radio" } as SongItem;

describe("isOnAir", () => {
  it("is true for a live playlist without a length only", () => {
    source.mimeType = "application/vnd.apple.mpegurl";
    expect(isOnAir(radio, 0)).toBe(true);
    expect(isOnAir(radio, 200)).toBe(false);
    expect(isOnAir(null, 0)).toBe(false);
    source.mimeType = "audio/mp4";
    expect(isOnAir(radio, 0)).toBe(false);
  });
});
