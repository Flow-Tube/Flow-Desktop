import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import type { Now } from "../api/live";

const publishNow = vi.hoisted(() => vi.fn());
vi.mock("../api/live", () => ({ publishNow }));
vi.mock("../api/env", () => ({ isTauriEnv: async () => true }));

import { usePlayerStore } from "../../store/usePlayerStore";
import { useLiveNow } from "./useLiveNow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Host() {
  useLiveNow();
  return null;
}

it("tells one state after the other, so an older one never arrives last", async () => {
  const told: string[] = [];
  const answers: Array<() => void> = [];
  publishNow.mockImplementation((now: Now) => {
    told.push(`${now.state} ${now.pos}`);
    return new Promise<void>((resolve) => answers.push(resolve));
  });
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Host)));

  usePlayerStore.setState({ currentVideo: { id: "v1", title: "T", channelName: "C" }, isPlaying: false, currentTime: 300 });
  usePlayerStore.setState({ isPlaying: true });
  await act(async () => undefined);
  expect(told).toEqual(["paused 300000"]);

  answers.shift()?.();
  await act(async () => undefined);
  expect(told).toEqual(["paused 300000", "playing 300000"]);
  await act(async () => root.unmount());
});
