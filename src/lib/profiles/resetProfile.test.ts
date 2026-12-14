import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const toasts: { message: string; variant?: string }[] = [];
let leaves = true;
let confirms = true;
let profileCount = 2;
let tickDownloads = false;

vi.mock("../api/pip", () => ({ closePipWindow: vi.fn(async () => calls.push("closePip")) }));
vi.mock("../api/discord", () => ({ clearDiscordPresence: vi.fn(async () => calls.push("clearDiscord")) }));
vi.mock("../api/profiles", () => ({
  resetRunningProfile: vi.fn(async (deleteDownloads: boolean) => calls.push(deleteDownloads ? "reset+downloads" : "reset")),
  listProfiles: vi.fn(async () => ({ profiles: Array.from({ length: profileCount }, (_, i) => ({ id: `p${i}` })) })),
}));
vi.mock("../backup/exportFile", () => ({ saveBackupFile: vi.fn(async () => null) }));
vi.mock("../linked/leaveFirst", () => ({ leaveGroupFirst: vi.fn(async () => leaves) }));
vi.mock("../dialogs", () => ({
  confirmAction: vi.fn(async (request: { option?: { onChange: (checked: boolean) => void } }) => {
    if (tickDownloads) request.option?.onChange(true);
    return confirms;
  }),
}));
vi.mock("../../store/useUiStore", () => ({
  useUiStore: { getState: () => ({ showToast: (toast: { message: string; variant?: string }) => toasts.push(toast) }) },
}));

import * as profilesApi from "../api/profiles";
import * as dialogs from "../dialogs";
import { askToResetProfile, resetProfile } from "./resetProfile";

beforeEach(() => {
  calls.length = 0;
  toasts.length = 0;
  leaves = true;
  confirms = true;
  profileCount = 2;
  tickDownloads = false;
  vi.mocked(dialogs.confirmAction).mockClear();
});

describe("resetProfile", () => {
  it("closes the pop-out and clears Discord before the backend restarts Flow", async () => {
    await expect(resetProfile()).resolves.toBe(true);
    expect(calls).toEqual(["closePip", "clearDiscord", "reset"]);
  });

  it("changes nothing when the user keeps the linked group", async () => {
    leaves = false;
    await expect(resetProfile()).resolves.toBe(false);
    expect(calls).toEqual([]);
  });
});

describe("askToResetProfile", () => {
  it("does nothing when the question is declined", async () => {
    confirms = false;
    await askToResetProfile();
    expect(calls).toEqual([]);
  });

  it("asks about this profile, without the downloads box, when there are others", async () => {
    tickDownloads = true;
    await askToResetProfile();
    const [request] = vi.mocked(dialogs.confirmAction).mock.lastCall ?? [];
    expect(request?.title).toBe("Reset this profile?");
    expect(request?.option).toBeUndefined();
    expect(calls).toEqual(["closePip", "clearDiscord", "reset"]);
  });

  it("asks about the whole app and passes the downloads box when Default is alone", async () => {
    profileCount = 1;
    tickDownloads = true;
    await askToResetProfile();
    const [request] = vi.mocked(dialogs.confirmAction).mock.lastCall ?? [];
    expect(request?.title).toBe("Reset Flow?");
    expect(request?.option?.label).toBe("Also delete downloaded videos and music");
    expect(calls).toEqual(["closePip", "clearDiscord", "reset+downloads"]);
  });

  it("says to finish syncing when sync is running", async () => {
    vi.mocked(profilesApi.resetRunningProfile).mockRejectedValueOnce({ kind: "profileSwitchRefused", message: "syncRunning" });
    await askToResetProfile();
    expect(toasts).toEqual([{ message: "Finish syncing before you reset this profile", variant: "error" }]);
  });
});
