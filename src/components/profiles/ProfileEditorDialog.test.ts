import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useProfilesStore } from "../../store/useProfilesStore";
import { ProfileEditorDialog } from "./ProfileEditorDialog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const defaultProfile = {
  id: "default",
  name: "",
  colorKey: "blue",
  avatar: { kind: "initial" as const, emoji: "", photoVersion: 0 },
  createdAt: 1,
  splashTone: "",
};

describe("ProfileEditorDialog", () => {
  let hiddenHost: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    hiddenHost = document.createElement("div");
    hiddenHost.setAttribute("aria-hidden", "true");
    hiddenHost.className = "pointer-events-none opacity-0";
    document.body.appendChild(hiddenHost);
    root = createRoot(hiddenHost);
    useProfilesStore.setState({
      view: {
        profiles: [defaultProfile],
        photos: {},
        defaultId: "default",
        activeId: "default",
        maxProfiles: 6,
        askWhosWatching: false,
        canCreateShortcut: false,
      },
      switchingTo: null,
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    hiddenHost.remove();
  });

  it("portals to document.body so it stays visible when opened from an invisible iOS popover host", async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(createElement(ProfileEditorDialog, { onClose }));
    });

    expect(hiddenHost.querySelector('[role="dialog"]')).toBeNull();
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.closest('[aria-hidden="true"]')).toBeNull();

    const cancel = [...document.body.querySelectorAll("button")].find((btn) => btn.textContent === "Cancel");
    expect(cancel).toBeDefined();
    await act(async () => cancel!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
