import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
const openExternalMock = vi.fn();
const isTauriMock = vi.fn(async () => true);

vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("./api/env", () => ({ isTauriEnv: () => isTauriMock() }));
vi.mock("./nativeGlass", () => ({ isNativeGlassEnabled: () => true }));
vi.mock("./openExternal", () => ({ openExternal: (...args: unknown[]) => openExternalMock(...args) }));
vi.mock("./i18n/index", () => ({ getString: (key: string, arg?: string) => (arg ? `${key}:${arg}` : key) }));

const { triggerIosUpdateAction, useIosUpdateStore } = await import("./iosUpdates");

const BASE_INFO = {
  currentVersion: "0.1.0-beta4",
  currentTag: "v0.1.0-beta4-ios.20261227",
  currentCommit: "abc1234",
  latestVersion: "0.1.0-beta4-ios.20261228",
  latestTag: "v0.1.0-beta4-ios.20261228",
  releaseUrl: "https://github.com/redshark-dev/Flow-iOS/releases/tag/v0.1.0-beta4-ios.20261228",
  publishedAt: "2026-12-28T04:00:00Z",
  releaseNotes: null,
  updateAvailable: true,
  distribution: "free" as const,
  hasDeveloperAccount: false,
  otaInstallUrl: null,
};

describe("iosUpdates", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    openExternalMock.mockReset();
    isTauriMock.mockResolvedValue(true);
    useIosUpdateStore.setState({ status: "idle", info: null, error: null, autoTriggeredTag: null });
  });

  it("notifies without auto-installing on a free Apple ID", async () => {
    invokeMock.mockResolvedValueOnce(BASE_INFO).mockResolvedValueOnce(true);
    await useIosUpdateStore.getState().check({ notify: true, autoInstall: true });
    expect(openExternalMock).not.toHaveBeenCalled();
    expect(invokeMock).toHaveBeenCalledWith("ios_notify_app_update", {
      tag: BASE_INFO.latestTag,
      title: "ios_update_available_title",
      body: "ios_update_available_body:0.1.0-beta4-ios.20261228",
    });
    await triggerIosUpdateAction(BASE_INFO);
    expect(openExternalMock).toHaveBeenCalledWith(BASE_INFO.releaseUrl);
  });

  it("auto-triggers signed OTA install once per release with a paid Developer account", async () => {
    const devInfo = {
      ...BASE_INFO,
      distribution: "developer" as const,
      hasDeveloperAccount: true,
      otaInstallUrl: "itms-services://?action=download-manifest&url=https%3A%2F%2Fexample.com%2Fmanifest.plist",
    };
    invokeMock.mockResolvedValue(devInfo);
    await useIosUpdateStore.getState().check({ notify: true, autoInstall: true });
    expect(openExternalMock).toHaveBeenCalledTimes(1);
    expect(openExternalMock).toHaveBeenCalledWith(devInfo.otaInstallUrl);
    await useIosUpdateStore.getState().check({ notify: true, autoInstall: true });
    expect(openExternalMock).toHaveBeenCalledTimes(1);
  });

  it("skips duplicate notifications on TestFlight and opens itms-beta://", async () => {
    const tfInfo = { ...BASE_INFO, distribution: "testflight" as const, hasDeveloperAccount: true };
    invokeMock.mockResolvedValueOnce(tfInfo);
    await useIosUpdateStore.getState().check({ notify: true, autoInstall: true });
    expect(invokeMock).toHaveBeenCalledTimes(1);
    await triggerIosUpdateAction(tfInfo);
    expect(openExternalMock).toHaveBeenCalledWith("itms-beta://");
  });
});
