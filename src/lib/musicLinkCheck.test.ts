import { afterEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { isDeadLink } from "./musicLinkCheck";

const answers = (status: number | null) =>
  vi.stubGlobal("fetch", vi.fn(() => (status === null ? Promise.reject(new Error("gone")) : Promise.resolve({ status, body: null }))));

describe("a song WebKit calls undecodable", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    invokeMock.mockClear();
  });

  it("has a dead link when the server refuses it, whatever its format", async () => {
    for (const status of [403, 502, null]) {
      answers(status);
      expect(await isDeadLink("song", "http://127.0.0.1/a", "audio/webm")).toBe(true);
    }
    expect(invokeMock).toHaveBeenCalledWith("ios_music_link_failed", { videoId: "song" });
  });

  it("is really undecodable when a link in another format than AAC answers", async () => {
    answers(206);
    expect(await isDeadLink("song", "http://127.0.0.1/a", "audio/webm")).toBe(false);
    expect(invokeMock).not.toHaveBeenCalled();
    expect(await isDeadLink("song", "http://127.0.0.1/a", "audio/mp4")).toBe(true);
  });
});
