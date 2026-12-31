import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NotificationRecord } from "../lib/api/notifications";

const dbMocks = vi.hoisted(() => ({
  getSetting: vi.fn(),
  setSetting: vi.fn(),
}));

const apiMocks = vi.hoisted(() => ({
  clearNotifications: vi.fn(),
  deleteNotification: vi.fn(),
  getNotifications: vi.fn(),
  getUnreadNotificationCount: vi.fn(),
  markNotificationsRead: vi.fn(),
  restoreNotification: vi.fn(),
}));

vi.mock("../lib/api/db", () => dbMocks);
vi.mock("../lib/api/notifications", () => apiMocks);

const { useNotificationStore } = await import("./useNotificationStore");

const makeNote = (id: number, overrides: Partial<NotificationRecord> = {}): NotificationRecord => ({
  id,
  videoId: `vid-${id}`,
  channelId: `UC-${id}`,
  channelName: `Channel ${id}`,
  title: `Video ${id}`,
  thumbnailUrl: null,
  publishedText: "1h ago",
  kind: "video",
  isRead: false,
  createdAt: id * 1000,
  ...overrides,
});

describe("useNotificationStore", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.values(dbMocks).forEach((m) => m.mockReset());
    Object.values(apiMocks).forEach((m) => m.mockReset());
    useNotificationStore.setState({
      notifications: [],
      unreadCount: 0,
      loading: false,
      loaded: false,
      channelNotifications: {},
      channelPrefsLoaded: false,
    });
  });

  it("loads notifications and settles loading flags on error", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    apiMocks.getNotifications.mockRejectedValueOnce(new Error("db locked"));
    apiMocks.getUnreadNotificationCount.mockResolvedValueOnce(0);

    await useNotificationStore.getState().loadNotifications();
    expect(useNotificationStore.getState()).toMatchObject({ loading: false, loaded: true, notifications: [] });
    errSpy.mockRestore();
  });

  it("deduplicates prepended notifications and only counts unread ones", () => {
    useNotificationStore.setState({ notifications: [makeNote(1, { isRead: true })], unreadCount: 0 });
    useNotificationStore.getState().prependNotifications([
      makeNote(1, { isRead: false }),
      makeNote(2, { isRead: false }),
      makeNote(3, { isRead: true }),
    ]);

    expect(useNotificationStore.getState().notifications.map((n) => n.id)).toEqual([2, 3, 1]);
    expect(useNotificationStore.getState().unreadCount).toBe(1);
  });

  it("rolls back markAllRead, removeNotification, restoreRemoved, and clearAll when persistence fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const n1 = makeNote(1, { isRead: false, createdAt: 100 });
    const n2 = makeNote(2, { isRead: true, createdAt: 200 });
    useNotificationStore.setState({ notifications: [n2, n1], unreadCount: 1 });

    // markAllRead rollback reloads from backend
    apiMocks.markNotificationsRead.mockRejectedValueOnce(new Error("fail"));
    apiMocks.getNotifications.mockResolvedValueOnce([n2, n1]);
    apiMocks.getUnreadNotificationCount.mockResolvedValueOnce(1);
    await useNotificationStore.getState().markAllRead();
    expect(useNotificationStore.getState().unreadCount).toBe(1);
    expect(useNotificationStore.getState().notifications[1]?.isRead).toBe(false);

    // removeNotification rollback restores list and refreshes count
    apiMocks.deleteNotification.mockRejectedValueOnce(new Error("fail"));
    apiMocks.getUnreadNotificationCount.mockResolvedValueOnce(1);
    await useNotificationStore.getState().removeNotification(1);
    expect(useNotificationStore.getState().notifications.map((n) => n.id)).toEqual([2, 1]);
    expect(useNotificationStore.getState().unreadCount).toBe(1);

    // clearAll rollback restores list and refreshes count
    apiMocks.clearNotifications.mockRejectedValueOnce(new Error("fail"));
    apiMocks.getUnreadNotificationCount.mockResolvedValueOnce(1);
    await useNotificationStore.getState().clearAll();
    expect(useNotificationStore.getState().notifications.map((n) => n.id)).toEqual([2, 1]);
    expect(useNotificationStore.getState().unreadCount).toBe(1);

    // restoreRemoved inserts sorted and rolls back on failure
    const n3 = makeNote(3, { isRead: false, createdAt: 150 });
    apiMocks.restoreNotification.mockResolvedValueOnce(undefined);
    await useNotificationStore.getState().restoreRemoved(n3);
    expect(useNotificationStore.getState().notifications.map((n) => n.id)).toEqual([2, 3, 1]);
    expect(useNotificationStore.getState().unreadCount).toBe(2);

    const n4 = makeNote(4, { isRead: false, createdAt: 300 });
    apiMocks.restoreNotification.mockRejectedValueOnce(new Error("fail"));
    apiMocks.getUnreadNotificationCount.mockResolvedValueOnce(2);
    await useNotificationStore.getState().restoreRemoved(n4);
    expect(useNotificationStore.getState().notifications.map((n) => n.id)).toEqual([2, 3, 1]);
    errSpy.mockRestore();
  });

  it("handles corrupt channel notification prefs, channel: prefix normalization, and toggle persistence", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    dbMocks.getSetting.mockResolvedValueOnce("{bad-json");
    await useNotificationStore.getState().loadChannelPreferences();
    expect(useNotificationStore.getState()).toMatchObject({ channelNotifications: {}, channelPrefsLoaded: true });

    expect(useNotificationStore.getState().isChannelNotificationEnabled("channel:UC123")).toBe(true);

    dbMocks.setSetting.mockResolvedValue(undefined);
    await useNotificationStore.getState().setChannelNotification("channel:UC123", false);
    expect(useNotificationStore.getState().isChannelNotificationEnabled("UC123")).toBe(false);
    expect(dbMocks.setSetting).toHaveBeenLastCalledWith("subscription_notifications", JSON.stringify({ UC123: false }));

    await useNotificationStore.getState().setChannelNotification("UC123", true);
    expect(useNotificationStore.getState().isChannelNotificationEnabled("channel:UC123")).toBe(true);
    expect(dbMocks.setSetting).toHaveBeenLastCalledWith("subscription_notifications", JSON.stringify({}));
    errSpy.mockRestore();
  });
});
