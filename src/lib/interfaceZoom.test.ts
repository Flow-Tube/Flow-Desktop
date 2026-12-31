import { afterEach, describe, expect, it, vi } from "vitest";

const { getCurrentWebview, isTauriEnv, setZoom } = vi.hoisted(() => {
  const setZoom = vi.fn(() => Promise.resolve());
  return { setZoom, getCurrentWebview: vi.fn(() => ({ setZoom })), isTauriEnv: vi.fn(() => Promise.resolve(true)) };
});
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview }));
vi.mock("./api/env", () => ({ isTauriEnv }));

import { applyInterfaceZoom, readInterfaceZoom, stepInterfaceZoom } from "./interfaceZoom";

afterEach(() => vi.clearAllMocks());

describe("interface zoom", () => {
  it("steps through browser sizes and stops at the ends", () => {
    expect(stepInterfaceZoom(1, 1)).toBe(1.1);
    expect(stepInterfaceZoom(1, -1)).toBe(0.9);
    expect(stepInterfaceZoom(2, 1)).toBe(2);
    expect(stepInterfaceZoom(0.67, -1)).toBe(0.67);
    expect(stepInterfaceZoom(1.5, 0)).toBe(1);
  });

  it("falls back to actual size for anything it can't use", () => {
    expect(readInterfaceZoom("1.25")).toBe(1.25);
    expect(readInterfaceZoom("9")).toBe(1);
    expect(readInterfaceZoom(undefined)).toBe(1);
  });

  it("sizes the webview inside Tauri", async () => {
    await applyInterfaceZoom(1.25);
    expect(setZoom).toHaveBeenCalledWith(1.25);
  });

  it("leaves a plain browser alone, where asking for the webview throws", async () => {
    isTauriEnv.mockResolvedValueOnce(false);
    await applyInterfaceZoom(1.25);
    expect(getCurrentWebview).not.toHaveBeenCalled();
  });

  it("reports a webview that refuses instead of rejecting", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    getCurrentWebview.mockImplementationOnce(() => { throw new TypeError("no metadata"); });
    await expect(applyInterfaceZoom(1.25)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
