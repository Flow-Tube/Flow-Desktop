import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const { api, loadLibrary, loadContinue, loadLists } = vi.hoisted(() => ({
  api: {
    readTitleImport: vi.fn(),
    applyTitleImport: vi.fn(),
    cancelTitleImport: vi.fn(),
    getTitleImports: vi.fn(),
    undoTitleImport: vi.fn(),
  },
  loadLibrary: vi.fn(),
  loadContinue: vi.fn(),
  loadLists: vi.fn(),
}));
vi.mock("../api/titleImports", () => api);
vi.mock("../../store/useTitlesStore", () => {
  const state = { loadLibrary: () => loadLibrary(), loadContinue: () => loadContinue(), progress: { x: [] } };
  return { useTitlesStore: { getState: () => state, setState: (next: object) => Object.assign(state, next) } };
});
vi.mock("../../store/useTitleListsStore", () => ({ useTitleListsStore: { getState: () => ({ load: () => loadLists() }) } }));

import { useTitleImport } from "./useTitleImport";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let hook: ReturnType<typeof useTitleImport>;
function Probe() {
  hook = useTitleImport();
  return null;
}

let root: Root | null = null;
async function settle() {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
}

const preview = { session: 7, source: "letterboxd", fileName: "x.zip", rows: 3, sure: 2, unsure: [], notes: [] };
const record = { id: 4, source: "letterboxd", fileName: "x.zip", titles: 2, episodes: 0, diary: 1, lists: 0, createdAt: 1, undoneAt: null };

beforeEach(async () => {
  for (const fn of [...Object.values(api), loadLibrary, loadContinue, loadLists]) fn.mockReset();
  api.getTitleImports.mockResolvedValue([]);
  act(() => {
    root = createRoot(document.createElement("div"));
    root.render(createElement(Probe));
  });
  await settle();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

describe("useTitleImport", () => {
  it("reads, shows progress, then writes only the picked rows and reloads the library", async () => {
    let report: (p: { done: number; total: number }) => void = () => undefined;
    let finish: (value: unknown) => void = () => undefined;
    api.readTitleImport.mockImplementation((_path: string, onProgress: typeof report) => {
      report = onProgress;
      return new Promise((resolve) => (finish = resolve));
    });
    act(() => void hook.read("/tmp/exports/x.zip"));
    expect(hook.state).toEqual({ stage: "reading", fileName: "x.zip", progress: null });
    act(() => report({ done: 1, total: 3 }));
    expect(hook.state).toMatchObject({ stage: "reading", progress: { done: 1, total: 3 } });
    await act(async () => finish(preview));
    expect(hook.state).toEqual({ stage: "review", preview });

    api.applyTitleImport.mockResolvedValue(record);
    api.getTitleImports.mockResolvedValue([record]);
    await act(async () => hook.apply({ 1: { row: 1, kind: "movie", tmdb: 9 }, 2: null }));
    await settle();
    expect(api.applyTitleImport).toHaveBeenCalledWith(7, [{ row: 1, kind: "movie", tmdb: 9 }]);
    expect(hook.state).toEqual({ stage: "done", record });
    expect(loadLibrary).toHaveBeenCalled();
    expect(loadLists).toHaveBeenCalled();
    expect(hook.past).toEqual([record]);
  });

  it("says why a file couldn't be read", async () => {
    api.readTitleImport.mockRejectedValue({ kind: "validation", message: "This isn't an export Flow can read" });
    await act(async () => hook.read("/x.csv"));
    expect(hook.state.stage).toBe("error");
  });

  it("closing a checked file forgets it on the backend", async () => {
    api.readTitleImport.mockResolvedValue(preview);
    api.cancelTitleImport.mockResolvedValue(undefined);
    await act(async () => hook.read("/x.zip"));
    act(() => hook.reset());
    expect(api.cancelTitleImport).toHaveBeenCalled();
    expect(hook.state).toEqual({ stage: "idle" });
  });
});
