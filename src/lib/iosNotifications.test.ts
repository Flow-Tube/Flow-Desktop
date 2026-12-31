import { beforeEach, describe, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({ tapped: null as string | null, action: null as string | null }));
vi.mock("./api/errors", () => ({
  invokeBackend: vi.fn(async (cmd: string) => {
    if (cmd === "ios_take_notification_action") {
      const payload = app.action;
      app.action = null;
      return payload;
    }
    const videoId = app.tapped;
    app.tapped = null;
    return videoId;
  }),
}));

import { onNotificationAction, onNotificationTapped, parseNotificationAction } from "./iosNotifications";

describe("onNotificationTapped", () => {
  let tap: () => void = () => {};
  const listen = async (onTap: () => void) => {
    tap = onTap;
    return () => {};
  };

  beforeEach(() => {
    app.tapped = null;
    app.action = null;
  });

  it("opens the video whose notification started the app", async () => {
    app.tapped = "cold";
    const open = vi.fn();
    await onNotificationTapped(listen, open);
    expect(open.mock.calls).toEqual([["cold"]]);
  });

  it("opens a video tapped while the app runs, once", async () => {
    const open = vi.fn();
    await onNotificationTapped(listen, open);
    expect(open).not.toHaveBeenCalled();
    app.tapped = "warm";
    tap();
    tap();
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    expect(open.mock.calls).toEqual([["warm"]]);
  });
});

describe("notification playlist actions", () => {
  beforeEach(() => {
    app.action = null;
  });

  it("parses valid notification actions and rejects malformed payloads", () => {
    expect(parseNotificationAction(null)).toBeNull();
    expect(parseNotificationAction("{bad")).toBeNull();
    expect(parseNotificationAction("null")).toBeNull();
    expect(parseNotificationAction(JSON.stringify({ action: "unknown", videoId: "abc" }))).toBeNull();
    expect(parseNotificationAction(JSON.stringify({ action: "watch_later", videoId: "   " }))).toBeNull();
    expect(
      parseNotificationAction(
        JSON.stringify({
          action: "new_playlist",
          videoId: "  abc123  ",
          title: "  Cool Video  ",
          channelName: "Flow Channel",
          playlistName: "Weekend",
        }),
      ),
    ).toEqual({
      action: "new_playlist",
      videoId: "abc123",
      title: "Cool Video",
      channelName: "Flow Channel",
      channelId: null,
      thumbnailUrl: null,
      publishedText: null,
      playlistName: "Weekend",
    });
  });

  it("delivers queued cold-start and warm notification actions once", async () => {
    let fire: () => void = () => {};
    const listen = async (onAction: () => void) => {
      fire = onAction;
      return () => {};
    };
    app.action = JSON.stringify({ action: "watch_later", videoId: "v1", title: "First", channelName: "Ch" });
    const handler = vi.fn();
    await onNotificationAction(handler, listen);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]?.[0]).toMatchObject({ action: "watch_later", videoId: "v1" });

    app.action = JSON.stringify({ action: "add_to_playlist", videoId: "v2", title: "Second", channelName: "Ch" });
    fire();
    fire();
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(2));
    expect(handler.mock.calls[1]?.[0]).toMatchObject({ action: "add_to_playlist", videoId: "v2" });
  });
});
