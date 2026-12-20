// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const getBrowserProfiles = vi.fn();
const readBrowserHistory = vi.fn();
const importBrowserHistory = vi.fn();
const stopBrowserHistoryLookup = vi.fn();
const refreshAfterRestore = vi.fn();
vi.mock("../api/browserHistory", () => ({
  getBrowserProfiles: () => getBrowserProfiles(),
  readBrowserHistory: (path: string) => readBrowserHistory(path),
  importBrowserHistory: (...args: unknown[]) => importBrowserHistory(...args),
  stopBrowserHistoryLookup: () => stopBrowserHistoryLookup(),
}));
vi.mock("./refreshAfterRestore", () => ({ refreshAfterRestore: () => refreshAfterRestore() }));

const { useBrowserHistoryImport } = await import("./useBrowserHistoryImport");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PREVIEW = { session: 7, visits: 9, videos: 4, newVideos: 3, shorts: 1, songs: 0, oldest: 1, newest: 2, lookUps: 3 };
const onDone = vi.fn();
let hook: ReturnType<typeof useBrowserHistoryImport>;
let root: Root;

function Probe() {
  hook = useBrowserHistoryImport(onDone);
  return null;
}

beforeEach(async () => {
  vi.resetAllMocks();
  getBrowserProfiles.mockResolvedValue({ profiles: [], sandboxed: false });
  stopBrowserHistoryLookup.mockResolvedValue(undefined);
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
});
afterEach(() => act(async () => root.unmount()));

it("saves nothing until the preview is confirmed", async () => {
  readBrowserHistory.mockResolvedValue({ type: "read", preview: PREVIEW });
  await act(async () => hook.read("/profile"));
  expect(hook.state).toEqual({ stage: "preview", preview: PREVIEW });
  expect(importBrowserHistory).not.toHaveBeenCalled();
  act(() => hook.cancel());
  expect(hook.state).toEqual({ stage: "choose" });
});

it("reports progress, can skip the lookups and then refreshes the app", async () => {
  let progress: (value: { done: number; total: number }) => void = () => {};
  let finish: (value: unknown) => void = () => {};
  importBrowserHistory.mockImplementation((_session, onProgress) => {
    progress = onProgress;
    return new Promise((resolve) => (finish = resolve));
  });
  let running: Promise<void> | undefined;
  await act(async () => void (running = hook.apply(7)));
  act(() => progress({ done: 1, total: 3 }));
  expect(hook.state).toEqual({ stage: "importing", progress: { done: 1, total: 3 }, stopping: false });
  act(() => hook.skipLookups());
  expect(stopBrowserHistoryLookup).toHaveBeenCalledOnce();
  expect(hook.state).toMatchObject({ stage: "importing", stopping: true });
  await act(async () => {
    finish({ type: "done", report: { history: 4 } });
    await running;
  });
  expect(refreshAfterRestore).toHaveBeenCalledOnce();
  expect(onDone).toHaveBeenCalledWith({ history: 4 });
  expect(hook.state).toEqual({ stage: "choose" });
});

it("says why a history could not be read", async () => {
  readBrowserHistory.mockResolvedValue({ type: "failed", reason: "no_videos" });
  await act(async () => hook.read("/profile"));
  expect(hook.state).toEqual({ stage: "choose", error: "This browser history has no YouTube videos." });
  readBrowserHistory.mockRejectedValue(new Error("gone"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  await act(async () => hook.read("/profile"));
  expect(hook.state).toEqual({ stage: "choose", error: "The import failed. Nothing more was changed." });
});
