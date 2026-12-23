import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LiveRequest } from "../lib/api/live";

vi.mock("../lib/api/linked", () => ({ getLinkedDevices: vi.fn(async () => []) }));
const api = vi.hoisted(() => ({
  getLiveStatus: vi.fn(async () => ({ available: true, devices: {}, online: [] })),
  onLive: vi.fn(async () => () => undefined),
  onLiveRequest: vi.fn(),
  sendLive: vi.fn(),
  setConsent: vi.fn(),
}));
const players = vi.hoisted(() => ({ applyCommand: vi.fn(), pauseHere: vi.fn(), playing: vi.fn(), startSession: vi.fn() }));
vi.mock("../lib/api/live", () => api);
vi.mock("../lib/live/players", () => players);

import { usePlayOnStore } from "./usePlayOnStore";

const PLAYING = { video: "v1", title: "T", by: "C", music: false, position: 5, duration: 60, playing: true, volume: 1, queue: ["v1"], index: 0 };
let deliver: (request: LiveRequest) => void = () => undefined;
const answer = (ref: number, ok: boolean) =>
  deliver({ from: "bb", seq: 1, ask: false, message: { type: "result", to: "me", ref, ok } });

beforeEach(async () => {
  vi.useFakeTimers();
  players.pauseHere.mockReset();
  players.playing.mockReturnValue(PLAYING);
  api.onLiveRequest.mockImplementation(async (handler: (request: LiveRequest) => void) => {
    deliver = handler;
    return () => undefined;
  });
  usePlayOnStore.setState({ controlling: null });
  await usePlayOnStore.getState().init(() => undefined);
});
afterEach(() => vi.useRealTimers());

/** A handoff the other device lets run out while it asks its user. */
async function handOffUnanswered(seq: number) {
  api.sendLive.mockResolvedValue(seq);
  const handing = expect(usePlayOnStore.getState().transferTo("bb")).rejects.toThrow("timeout");
  await vi.advanceTimersByTimeAsync(26_000);
  await handing;
  expect(players.pauseHere).not.toHaveBeenCalled();
}

describe("a handoff granted after its wait", () => {
  it("stops here once the other device plays", async () => {
    await handOffUnanswered(21);
    answer(21, true);
    expect(players.pauseHere).toHaveBeenCalledOnce();
    expect(usePlayOnStore.getState().controlling).toBe("bb");
  });

  it("changes nothing when it is declined, or something else plays here by then", async () => {
    await handOffUnanswered(22);
    answer(22, false);
    await handOffUnanswered(23);
    players.playing.mockReturnValue({ ...PLAYING, video: "v2" });
    answer(23, true);
    expect(players.pauseHere).not.toHaveBeenCalled();
    expect(usePlayOnStore.getState().controlling).toBeNull();
  });
});
