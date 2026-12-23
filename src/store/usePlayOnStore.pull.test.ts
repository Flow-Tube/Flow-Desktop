import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LiveRequest, LiveStatus } from "../lib/api/live";

vi.mock("../lib/api/linked", () => ({ getLinkedDevices: vi.fn(async () => []) }));
const api = vi.hoisted(() => ({
  getLiveStatus: vi.fn(),
  onLive: vi.fn(),
  onLiveRequest: vi.fn(),
  sendLive: vi.fn(),
  setConsent: vi.fn(),
}));
const players = vi.hoisted(() => ({
  applyCommand: vi.fn(),
  pauseHere: vi.fn(),
  playing: vi.fn(() => null),
  startSession: vi.fn(async () => undefined),
}));
vi.mock("../lib/api/live", () => api);
vi.mock("../lib/live/players", () => players);

import { usePlayOnStore } from "./usePlayOnStore";
import { useUiStore } from "./useUiStore";

const PAUSE = { type: "cmd", to: "bb", cmd: "pause" };
let deliver: (request: LiveRequest) => void = () => undefined;
let report: (status: LiveStatus) => void = () => undefined;
let seq = 100;
const showToast = vi.fn();

const statusOf = (state: "playing" | "paused"): LiveStatus => ({
  available: true,
  online: ["bb"],
  devices: {
    bb: {
      kind: "phone",
      can: [],
      now: { video: "v1", title: "T", by: "C", music: false, link: null, pos: 5000, dur: 600_000, state, vol: 100, queue: ["v1"], index: 0 },
      nowAtMs: Date.now(),
      heardAtMs: Date.now(),
    },
  },
});

beforeEach(async () => {
  vi.useFakeTimers();
  api.sendLive.mockReset().mockImplementation(async () => (seq += 1));
  api.getLiveStatus.mockImplementation(async () => statusOf("playing"));
  api.onLive.mockImplementation(async (handler: typeof report) => {
    report = handler;
    return () => undefined;
  });
  api.onLiveRequest.mockImplementation(async (handler: typeof deliver) => {
    deliver = handler;
    return () => undefined;
  });
  showToast.mockReset();
  useUiStore.setState({ showToast });
  await usePlayOnStore.getState().init(() => undefined);
  usePlayOnStore.setState({ controlling: "bb" });
  await usePlayOnStore.getState().pullFrom("bb");
  expect(api.sendLive.mock.calls).toEqual([[PAUSE]]);
});
afterEach(() => vi.useRealTimers());

describe("taking playback back from a device", () => {
  it("asks once when the device answers", async () => {
    deliver({ from: "bb", seq: 1, ask: false, message: { type: "result", to: "me", ref: seq, ok: true } });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(api.sendLive).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("asks again while the device plays on without an answer, and says so in the end", async () => {
    await vi.advanceTimersByTimeAsync(5100);
    expect(api.sendLive).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(api.sendLive.mock.calls).toEqual([[PAUSE], [PAUSE], [PAUSE]]);
    expect(showToast).toHaveBeenCalledOnce();
  });

  it("stops asking once the device paused, or is controlled again", async () => {
    report(statusOf("paused"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(api.sendLive).toHaveBeenCalledOnce();

    report(statusOf("playing"));
    usePlayOnStore.setState({ controlling: "bb" });
    await usePlayOnStore.getState().pullFrom("bb");
    usePlayOnStore.setState({ controlling: "bb" });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(api.sendLive).toHaveBeenCalledTimes(2);
    expect(showToast).not.toHaveBeenCalled();
  });
});
