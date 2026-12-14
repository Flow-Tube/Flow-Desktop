import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UpdateSupport } from "../lib/updateSupport";

const checkForAppUpdate = vi.fn();
const getUpdateSupport = vi.fn<() => Promise<UpdateSupport>>();
const manualUpdatePackage = vi.fn();
const downloadAndInstallUpdate = vi.fn();

vi.mock("../lib/api/updater", () => ({
  checkForAppUpdate: (...args: unknown[]) => checkForAppUpdate(...args),
  getUpdateSupport: () => getUpdateSupport(),
  downloadAndInstallUpdate: (...args: unknown[]) => downloadAndInstallUpdate(...args),
  manualUpdatePackage: (...args: unknown[]) => manualUpdatePackage(...args),
  relaunchApp: vi.fn(),
}));

vi.mock("../lib/updateNotes", () => ({
  updateNotesFor: vi.fn(async () => null),
}));

vi.mock("../lib/api/db", () => ({
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => undefined),
}));

const { useUpdaterStore } = await import("./useUpdaterStore");

describe("useUpdaterStore.checkForUpdates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUpdaterStore.setState({ phase: "idle", support: null });
  });

  it("never asks the updater when the install can't update itself", async () => {
    getUpdateSupport.mockResolvedValue({ supported: false, reason: "flatpak" });

    await expect(useUpdaterStore.getState().checkForUpdates({ silent: true })).resolves.toBe(
      "unsupported",
    );
    expect(checkForAppUpdate).not.toHaveBeenCalled();
    expect(useUpdaterStore.getState().support).toEqual({ supported: false, reason: "flatpak" });
    expect(useUpdaterStore.getState().phase).toBe("idle");
  });

  it("checks normally when updates are supported", async () => {
    getUpdateSupport.mockResolvedValue({ supported: true, reason: null });
    checkForAppUpdate.mockResolvedValue(null);

    await expect(useUpdaterStore.getState().checkForUpdates()).resolves.toBe("uptodate");
    expect(checkForAppUpdate).toHaveBeenCalledTimes(1);
  });
});

describe("useUpdaterStore with an RPM that rpm refuses (#942)", () => {
  const update = { version: "0.1.0-nightly.2083", currentVersion: "0.1.0-nightly.2073", rawJson: {} };
  const rpm = { url: "https://example.com/Flow.rpm", command: "sudo dnf install ./Flow.rpm" };

  beforeEach(() => {
    vi.clearAllMocks();
    useUpdaterStore.setState({ phase: "idle", support: null, manualPackage: null });
    getUpdateSupport.mockResolvedValue({ supported: true, reason: null });
    checkForAppUpdate.mockResolvedValue(update);
  });

  it("offers the package instead of an install that would ask for a password and fail", async () => {
    manualUpdatePackage.mockResolvedValue(rpm);

    await expect(useUpdaterStore.getState().checkForUpdates()).resolves.toBe("available");
    expect(useUpdaterStore.getState().phase).toBe("manual");
    expect(useUpdaterStore.getState().manualPackage).toEqual(rpm);
  });

  it("installs in the app when rpm takes the package", async () => {
    manualUpdatePackage.mockResolvedValue(null);

    await useUpdaterStore.getState().checkForUpdates();
    expect(useUpdaterStore.getState().phase).toBe("available");
  });

  it("offers the package after an RPM install fails", async () => {
    manualUpdatePackage.mockResolvedValueOnce(null).mockResolvedValueOnce(rpm);
    downloadAndInstallUpdate.mockRejectedValue(new Error("Failed to install package"));

    await useUpdaterStore.getState().checkForUpdates();
    await useUpdaterStore.getState().installUpdate();
    expect(manualUpdatePackage).toHaveBeenLastCalledWith(update, true);
    expect(useUpdaterStore.getState().phase).toBe("manual");
  });

  it("still shows the error elsewhere", async () => {
    manualUpdatePackage.mockResolvedValue(null);
    downloadAndInstallUpdate.mockRejectedValue(new Error("network"));

    await useUpdaterStore.getState().checkForUpdates();
    await useUpdaterStore.getState().installUpdate();
    expect(useUpdaterStore.getState().phase).toBe("error");
  });
});
