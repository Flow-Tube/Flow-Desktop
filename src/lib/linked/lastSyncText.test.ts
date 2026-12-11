import { describe, expect, it } from "vitest";

import type { LinkedStatus } from "../api/linked";
import { formatYouTubeRelativeTime } from "../publishedDate";
import { lastSyncText } from "./lastSyncText";

const HOUR = 60 * 60 * 1000;

const status = (over: Partial<LinkedStatus>): LinkedStatus => ({
  kind: "lan",
  loginRefused: false,
  loginDue: false,
  recoverySaved: true,
  recoveryNotice: null,
  recoveryDue: false,
  syncing: false,
  ...over,
});

describe("lastSyncText", () => {
  it("keeps the last real sync after a run on another network (#936)", () => {
    const synced = Date.now() - 3 * HOUR;
    const run = Date.now();
    const text = lastSyncText(status({ syncedMs: synced, nearby: false, lastSync: { atMs: run } }), false);
    expect(text.text).toBe(`This device: synced ${formatYouTubeRelativeTime(synced)}`);
    expect(text.hint).toBe(`Tried ${formatYouTubeRelativeTime(run)}, no device on this network`);
  });

  it("shows no hint while a device of the group is on this network", () => {
    const at = Date.now();
    expect(lastSyncText(status({ syncedMs: at, nearby: true, lastSync: { atMs: at } }), false).hint).toBeNull();
  });

  it("says the server didn't answer a run that went on without it", () => {
    const synced = Date.now() - HOUR;
    const text = lastSyncText(
      status({ kind: "server", syncedMs: synced, lastSync: { atMs: Date.now(), storeAnswered: false } }),
      false,
    );
    expect(text.hint).toContain("the server didn't answer");
    expect(text.text).toBe(`This device: synced ${formatYouTubeRelativeTime(synced)}`);
  });

  it("says nothing more when the server answered", () => {
    const at = Date.now();
    expect(
      lastSyncText(status({ kind: "server", syncedMs: at, lastSync: { atMs: at, storeAnswered: true } }), false).hint,
    ).toBeNull();
  });

  it("is never synced until a real exchange, even after runs", () => {
    const text = lastSyncText(status({ syncedMs: null, nearby: false, lastSync: { atMs: Date.now() } }), false);
    expect(text.text).toBe("Not synced yet");
  });

  it("shows a failure and a run in progress as before", () => {
    const failed = lastSyncText(status({ syncedMs: 1, lastSync: { atMs: 2, error: "network" } }), false);
    expect(failed.text.startsWith("Last sync failed:")).toBe(true);
    expect(failed.hint).toBeNull();
    expect(lastSyncText(status({}), true)).toEqual({ text: "Syncing…", hint: null });
  });
});
