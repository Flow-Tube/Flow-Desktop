import { beforeEach, describe, expect, it, vi } from "vitest";

const takeLaunchProfile = vi.fn();
const listProfiles = vi.fn();
vi.mock("../api/profiles", () => ({
  takeLaunchProfile: () => takeLaunchProfile(),
  listProfiles: () => listProfiles(),
}));
vi.mock("./switchProfile", () => ({ switchProfile: vi.fn(async () => undefined) }));

import { useProfilesStore } from "../../store/useProfilesStore";
import { useUiStore } from "../../store/useUiStore";
import { getString } from "../i18n/index";
import { openLaunchProfile, openRequestedProfile } from "./openProfile";
import { switchProfile } from "./switchProfile";

const avatar = { kind: "initial", emoji: "", photoVersion: 0 };
const mine = { id: "d", name: "Me", colorKey: "blue", avatar, createdAt: 1, splashTone: "" };
const study = { id: "s", name: "Study", colorKey: "teal", avatar, createdAt: 2, splashTone: "" };

beforeEach(() => {
  vi.clearAllMocks();
  listProfiles.mockResolvedValue({ profiles: [mine, study], photos: {}, defaultId: "d", activeId: "d", maxProfiles: 5 });
  useProfilesStore.setState({ view: null, switchingTo: null });
});

describe("opening a profile from its shortcut", () => {
  it("switches to it", async () => {
    await openRequestedProfile("s");
    expect(switchProfile).toHaveBeenCalledWith(study);
  });

  it("leaves the profile already open, an unknown one and a switch under way alone", async () => {
    await openRequestedProfile("d");
    await openRequestedProfile("gone");
    useProfilesStore.setState({ switchingTo: mine });
    await openRequestedProfile("s");
    expect(switchProfile).not.toHaveBeenCalled();
  });

  it("says why when the switch is refused", async () => {
    vi.mocked(switchProfile).mockRejectedValueOnce({ kind: "profileSwitchRefused", message: "syncRunning" });
    const showToast = vi.spyOn(useUiStore.getState(), "showToast");
    await openRequestedProfile("s");
    expect(showToast).toHaveBeenCalledWith({ message: getString("profiles_switch_refused_sync"), variant: "error" });
    expect(useProfilesStore.getState().switchingTo).toBeNull();
  });

  it("does nothing for a launch without one", async () => {
    takeLaunchProfile.mockResolvedValue(null);
    await openLaunchProfile();
    expect(listProfiles).not.toHaveBeenCalled();
    takeLaunchProfile.mockResolvedValue("s");
    await openLaunchProfile();
    expect(switchProfile).toHaveBeenCalledWith(study);
  });
});
