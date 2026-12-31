import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncStatus } from "../lib/api/sync";

const syncApi = vi.hoisted(() => ({
  cancelSync: vi.fn(),
  getSyncDeviceInfo: vi.fn(),
  getSyncStatus: vi.fn(),
  onSyncStatus: vi.fn(),
  respondSyncConsent: vi.fn(),
  scanSyncJoin: vi.fn(),
  startSyncHost: vi.fn(),
  startSyncHostReceive: vi.fn(),
}));

const isTauriMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("../lib/api/sync", () => syncApi);
vi.mock("../lib/api/env", () => ({ isTauriEnv: () => isTauriMock() }));
vi.mock("../lib/syncErrors", () => ({
  syncErrorMessage: (kind: string, message: string) => `${kind}:${message}`,
}));

const { useSyncStore } = await import("./useSyncStore");

describe("useSyncStore", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.values(syncApi).forEach((m) => m.mockReset());
    isTauriMock.mockReset().mockResolvedValue(true);
    useSyncStore.setState({
      initialized: false,
      device: null,
      status: { phase: "idle" },
      hostInfo: null,
      error: null,
      busy: false,
    });
  });

  it("initializes once, skips listener outside Tauri, and clears stale hostInfo on phase transitions", async () => {
    isTauriMock.mockResolvedValueOnce(false);
    await useSyncStore.getState().init();
    expect(syncApi.onSyncStatus).not.toHaveBeenCalled();

    useSyncStore.setState({ initialized: false });
    const statusHolder: { cb?: (s: SyncStatus) => void } = {};
    syncApi.onSyncStatus.mockImplementationOnce(async (cb: (s: SyncStatus) => void) => {
      statusHolder.cb = cb;
      return () => {};
    });
    syncApi.getSyncDeviceInfo.mockResolvedValueOnce({ deviceId: "d1", deviceName: "iPhone" });
    syncApi.getSyncStatus.mockResolvedValueOnce({ phase: "hosting" });

    await useSyncStore.getState().init();
    await useSyncStore.getState().init(); // idempotent
    expect(syncApi.onSyncStatus).toHaveBeenCalledTimes(1);
    expect(useSyncStore.getState().device).toEqual({ deviceId: "d1", deviceName: "iPhone" });

    useSyncStore.setState({ hostInfo: { qrPayload: "flow://qr", expiresAt: 999 } as never });
    statusHolder.cb?.({ phase: "awaitingConsent" } as SyncStatus);
    expect(useSyncStore.getState().hostInfo).not.toBeNull();

    statusHolder.cb?.({ phase: "transferring" } as SyncStatus);
    expect(useSyncStore.getState().hostInfo).toBeNull();

    statusHolder.cb?.({ phase: "error", errorKind: "network", message: "timed out" } as SyncStatus);
    expect(useSyncStore.getState().error).toBe("network:timed out");
  });

  it("trims QR input on join and surfaces normalized errors from startHost, hostReceive, join, and respondConsent", async () => {
    syncApi.scanSyncJoin.mockResolvedValueOnce(undefined);
    await useSyncStore.getState().join("  flow-sync://token  ");
    expect(syncApi.scanSyncJoin).toHaveBeenCalledWith("flow-sync://token");
    expect(useSyncStore.getState()).toMatchObject({ busy: false, error: null });

    syncApi.startSyncHost.mockRejectedValueOnce({ kind: "timeout", message: "no peer" });
    await useSyncStore.getState().startHost(["subscriptions"]);
    expect(useSyncStore.getState()).toMatchObject({ busy: false, error: "timeout:no peer" });

    syncApi.startSyncHostReceive.mockRejectedValueOnce(new Error("socket busy"));
    await useSyncStore.getState().hostReceive();
    expect(useSyncStore.getState().busy).toBe(false);
    expect(useSyncStore.getState().error).toContain("socket busy");

    syncApi.respondSyncConsent.mockRejectedValueOnce(new Error("consent failed"));
    await useSyncStore.getState().respondConsent(true);
    expect(useSyncStore.getState().error).toContain("consent failed");
  });

  it("cancels mid-flight sessions on reset, clears finished sessions locally, and resets even if cancelSync fails", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    syncApi.cancelSync.mockRejectedValueOnce(new Error("already closed"));
    useSyncStore.setState({
      status: { phase: "transferring" } as SyncStatus,
      hostInfo: { qrPayload: "qr" } as never,
      error: "old",
      busy: true,
    });

    await useSyncStore.getState().reset();
    expect(syncApi.cancelSync).toHaveBeenCalledTimes(1);
    expect(useSyncStore.getState()).toMatchObject({
      status: { phase: "idle" },
      hostInfo: null,
      error: null,
      busy: false,
    });

    useSyncStore.setState({ status: { phase: "completed" } as SyncStatus, error: "stale" });
    await useSyncStore.getState().reset();
    expect(syncApi.cancelSync).toHaveBeenCalledTimes(1); // not called again for finished session
    expect(useSyncStore.getState()).toMatchObject({ status: { phase: "idle" }, error: null });
    warnSpy.mockRestore();
  });
});
