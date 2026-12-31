import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
const glassEnabled = vi.hoisted(() => ({ value: true }));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock("./nativeGlass", () => ({
  isNativeGlassEnabled: () => glassEnabled.value,
}));

const {
  authenticateOwner,
  configurePrivacy,
  getNativeAppIcon,
  hapticTick,
  openNotificationSettings,
  readDeviceInfo,
  scheduleBedtime,
  setHapticsEnabled,
  setNativeAppIcon,
  shareTextFile,
} = await import("./iosDevice");

describe("iosDevice", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    glassEnabled.value = true;
  });

  it("returns backend owner auth outcome and fails closed to 'failed' on IPC error", async () => {
    invokeMock.mockResolvedValueOnce("owner");
    expect(await authenticateOwner("Unlock Flow")).toBe("owner");
    expect(invokeMock).toHaveBeenCalledWith("ios_privacy_authenticate", { reason: "Unlock Flow" });

    invokeMock.mockResolvedValueOnce("refused");
    expect(await authenticateOwner("Unlock Flow")).toBe("refused");

    invokeMock.mockResolvedValueOnce("unavailable");
    expect(await authenticateOwner("Unlock Flow")).toBe("unavailable");

    invokeMock.mockRejectedValueOnce(new Error("biometrics bridge crashed"));
    expect(await authenticateOwner("Unlock Flow")).toBe("failed");
  });

  it("handles app icon get/set both off iOS and on iOS with error fallbacks", async () => {
    glassEnabled.value = false;
    expect(await setNativeAppIcon("dark")).toBe("ok");
    expect(await getNativeAppIcon()).toBeNull();
    expect(invokeMock).not.toHaveBeenCalled();

    glassEnabled.value = true;
    invokeMock.mockResolvedValueOnce("unsupported");
    expect(await setNativeAppIcon("dark")).toBe("unsupported");

    invokeMock.mockRejectedValueOnce(new Error("icon error"));
    expect(await setNativeAppIcon("dark")).toBe("failed");

    invokeMock.mockResolvedValueOnce("midnight");
    expect(await getNativeAppIcon()).toBe("midnight");

    invokeMock.mockRejectedValueOnce(new Error("read error"));
    expect(await getNativeAppIcon()).toBeNull();
  });

  it("gates native device commands behind isNativeGlassEnabled and logs IPC failures", async () => {
    glassEnabled.value = false;
    configurePrivacy({
      lock: true,
      graceSeconds: 30,
      hideInSwitcher: true,
      title: "Flow",
      unlock: "Unlock",
      reason: "Private",
    });
    setHapticsEnabled(false);
    hapticTick();
    openNotificationSettings();
    scheduleBedtime({ hour: 22, minute: 30, title: "Bedtime", body: "Sleep" });
    expect(invokeMock).not.toHaveBeenCalled();

    glassEnabled.value = true;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    invokeMock.mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);

    hapticTick();
    scheduleBedtime(null);
    await vi.waitFor(() => expect(warnSpy).toHaveBeenCalledWith("ios_haptic failed", expect.any(Error)));
    expect(invokeMock).toHaveBeenCalledWith("ios_schedule_bedtime", { spec: null });
    warnSpy.mockRestore();
  });

  it("forwards shareTextFile and readDeviceInfo directly to Tauri invoke", async () => {
    invokeMock.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ model: "iPhone16,1", system: "iOS 18.2" });
    await shareTextFile("backup.json", "{}");
    expect(invokeMock).toHaveBeenCalledWith("ios_share_text", { name: "backup.json", text: "{}" });
    expect(await readDeviceInfo()).toEqual({ model: "iPhone16,1", system: "iOS 18.2" });
  });
});
