import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({
  getStremioAddons: vi.fn(),
  setStremioAddonEnabled: vi.fn(),
  addStremioAddon: vi.fn(),
  removeStremioAddon: vi.fn(),
}));
vi.mock("../api/mediaExt", () => api);

import { useStremioAddons, type StremioAddons } from "./useStremioAddons";

const addon = { id: "stremio:a", name: "A", version: "1", description: "", logo: null, host: "a.example", enabled: true };

let root: Root | null = null;

async function mount(): Promise<{ current: StremioAddons }> {
  const latest = { current: null as unknown as StremioAddons };
  function Probe() {
    latest.current = useStremioAddons(true);
    return null;
  }
  root = createRoot(document.createElement("div"));
  await act(async () => root!.render(createElement(Probe)));
  return latest;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.resetAllMocks();
});

describe("useStremioAddons", () => {
  it("switches an add-on at once and back when saving fails", async () => {
    api.getStremioAddons.mockResolvedValue([addon]);
    api.setStremioAddonEnabled.mockRejectedValue(new Error("disk full"));
    const hook = await mount();
    expect(hook.current.addons?.[0]?.enabled).toBe(true);

    let failed = false;
    await act(async () => {
      await hook.current.setEnabled("stremio:a", false).catch(() => {
        failed = true;
      });
    });
    expect(failed).toBe(true);
    expect(hook.current.addons?.[0]?.enabled).toBe(true);
  });

  it("keeps the switch when saving works", async () => {
    api.getStremioAddons.mockResolvedValue([addon]);
    api.setStremioAddonEnabled.mockResolvedValue(undefined);
    const hook = await mount();
    await act(async () => {
      await hook.current.setEnabled("stremio:a", false);
    });
    expect(hook.current.addons?.[0]?.enabled).toBe(false);
  });
});
