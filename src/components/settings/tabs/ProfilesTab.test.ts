import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listProfiles = vi.fn();
const createProfileShortcut = vi.fn();
vi.mock("../../../lib/api/profiles", async (original) => ({
  ...(await original<typeof import("../../../lib/api/profiles")>()),
  listProfiles: () => listProfiles(),
  createProfileShortcut: (...args: unknown[]) => createProfileShortcut(...args),
}));
vi.mock("../../../lib/profiles/shortcutIcon", () => ({ drawShortcutIcon: vi.fn(async () => "cG5n") }));

import { getString } from "../../../lib/i18n/index";
import { useProfilesStore } from "../../../store/useProfilesStore";
import { useUiStore } from "../../../store/useUiStore";
import { ProfilesTab } from "./ProfilesTab";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const avatar = { kind: "initial", emoji: "", photoVersion: 0 };
const unnamed = { id: "d", name: "", colorKey: "blue", avatar, createdAt: 1, splashTone: "" };
const view = { profiles: [unnamed], photos: {}, defaultId: "d", activeId: "d", maxProfiles: 5, askWhosWatching: true };

describe("Create shortcut in a profile's menu", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    useProfilesStore.setState({ view: null, switchingTo: null });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const openMenu = async (canCreateShortcut: boolean) => {
    listProfiles.mockResolvedValue({ ...view, canCreateShortcut });
    await act(async () => root.render(createElement(ProfilesTab)));
    await act(async () =>
      document.querySelector<HTMLElement>(`[aria-label="${getString("profiles_more", "Default")}"]`)!.click(),
    );
    return [...document.querySelectorAll<HTMLElement>("button")].find((item) =>
      item.textContent?.includes(getString("profiles_create_shortcut")),
    );
  };

  it("isn't offered where this build can't make one", async () => {
    expect(await openMenu(false)).toBeUndefined();
    expect(document.body.textContent).toContain(getString("profiles_edit"));
  });

  it("sends the name as shown and the avatar, and says where the shortcut went", async () => {
    createProfileShortcut.mockResolvedValue(undefined);
    const showToast = vi.spyOn(useUiStore.getState(), "showToast");
    const item = await openMenu(true);
    await act(async () => item!.click());
    expect(createProfileShortcut).toHaveBeenCalledWith("d", "Default", "cG5n");
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
  });

  it("says when it couldn't be made", async () => {
    createProfileShortcut.mockRejectedValue(new Error("disk"));
    const showToast = vi.spyOn(useUiStore.getState(), "showToast");
    const item = await openMenu(true);
    await act(async () => item!.click());
    expect(showToast).toHaveBeenCalledWith({ message: getString("profiles_shortcut_failed"), variant: "error" });
  });
});
