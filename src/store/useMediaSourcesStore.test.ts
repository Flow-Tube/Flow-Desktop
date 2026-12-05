import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  addRepo: vi.fn(),
  getExtensions: vi.fn(),
  getRepos: vi.fn(),
  removeRepo: vi.fn(),
  setExtensionOrder: vi.fn(),
  setExtensionsEnabled: vi.fn(),
  updateRepos: vi.fn(),
}));
vi.mock("../lib/api/mediaExt", () => api);
const ui = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("./useUiStore", () => ({ useUiStore: { getState: () => ui } }));

import type { ExtensionSummary } from "../lib/api/mediaExt";
import { useMediaSourcesStore } from "./useMediaSourcesStore";

const ext = (id: string, priority: number): ExtensionSummary => ({
  id,
  name: id,
  kind: "provider",
  version: "1.0.0",
  languages: [],
  repoUrl: "https://r/index.json",
  enabled: false,
  priority,
  status: null,
  browser: false,
  eval: false,
});

describe("useMediaSourcesStore", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useMediaSourcesStore.setState({ repos: [], extensions: [ext("a", 0), ext("b", 1), ext("c", 2)], loaded: true, checking: false });
  });

  it("switches extensions at once and goes back when the save fails", async () => {
    api.setExtensionsEnabled.mockResolvedValueOnce(undefined);
    await useMediaSourcesStore.getState().setEnabled(["a", "c"], true);
    expect(useMediaSourcesStore.getState().extensions.map((e) => e.enabled)).toEqual([true, false, true]);

    api.setExtensionsEnabled.mockRejectedValueOnce(new Error("disk"));
    await useMediaSourcesStore.getState().setEnabled(["b"], true);
    expect(useMediaSourcesStore.getState().extensions.map((e) => e.enabled)).toEqual([true, false, true]);
    expect(ui.showToast).toHaveBeenCalledOnce();
  });

  it("reorders at once", async () => {
    api.setExtensionOrder.mockResolvedValueOnce(undefined);
    await useMediaSourcesStore.getState().setOrder(["c", "a"]);
    expect(useMediaSourcesStore.getState().extensions.map((e) => e.id)).toEqual(["c", "a", "b"]);
    expect(api.setExtensionOrder).toHaveBeenCalledWith(["c", "a"]);
  });

  it("reports a failed check and reloads the lists either way", async () => {
    api.updateRepos.mockRejectedValueOnce({ kind: "extensionRepoUntrusted", message: "key" });
    api.getRepos.mockResolvedValue([]);
    api.getExtensions.mockResolvedValue([]);
    const error = await useMediaSourcesStore.getState().update(true);
    expect(error?.kind).toBe("extensionRepoUntrusted");
    expect(api.getRepos).toHaveBeenCalled();
    expect(useMediaSourcesStore.getState().checking).toBe(false);
  });
});
