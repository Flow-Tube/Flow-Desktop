import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const reachableLocalFiles = vi.fn();
vi.mock("../api/titleLocalMatches", () => ({ reachableLocalFiles: (ids: string[]) => reachableLocalFiles(ids) }));

import { resetFileReachable, useFileReachable } from "./fileReachable";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const seen: Record<string, boolean | undefined> = {};
function Probe({ id }: { id: string }) {
  seen[id] = useFileReachable(id);
  return null;
}

let root: Root | null = null;
function render(ids: string[]) {
  act(() => {
    root ??= createRoot(document.createElement("div"));
    root.render(ids.map((id) => createElement(Probe, { key: id, id })));
  });
}

/** Lets the batched call and its answer land. */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

beforeEach(() => {
  resetFileReachable();
  reachableLocalFiles.mockReset();
  for (const key of Object.keys(seen)) delete seen[key];
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

describe("useFileReachable", () => {
  it("asks once for every file a page shows and reports each", async () => {
    reachableLocalFiles.mockResolvedValue(["a"]);
    render(["a", "b"]);
    expect(seen.a).toBeUndefined();
    await settle();
    expect(seen).toEqual({ a: true, b: false });
    expect(reachableLocalFiles).toHaveBeenCalledTimes(1);
    expect(reachableLocalFiles.mock.calls[0]![0]).toEqual(["a", "b"]);
  });

  it("asks again when the window regains focus, so a drive plugged back in shows", async () => {
    reachableLocalFiles.mockResolvedValueOnce([]).mockResolvedValueOnce(["a"]);
    render(["a"]);
    await settle();
    expect(seen.a).toBe(false);
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(seen.a).toBe(true);
  });

  it("counts a failed answer as reachable, so playing says what is wrong", async () => {
    reachableLocalFiles.mockRejectedValue(new Error("ipc"));
    render(["a"]);
    await settle();
    expect(seen.a).toBe(true);
  });
});
