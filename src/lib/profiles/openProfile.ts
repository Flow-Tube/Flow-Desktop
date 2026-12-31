import { takeLaunchProfile } from "../api/profiles";
import { useProfilesStore } from "../../store/useProfilesStore";
import { useUiStore } from "../../store/useUiStore";
import { profileErrorMessage } from "./profileErrors";

/** Switches to the profile a shortcut asked for. The one already open needs nothing more. */
export async function openRequestedProfile(id: string): Promise<void> {
  await useProfilesStore.getState().load();
  const { view, switchingTo, switchTo } = useProfilesStore.getState();
  const profile = view?.profiles.find((item) => item.id === id);
  if (!profile || id === view?.activeId || switchingTo) return;
  try {
    await switchTo(profile);
  } catch (reason) {
    useUiStore.getState().showToast({ message: profileErrorMessage(reason, "profiles_switch_failed"), variant: "error" });
  }
}

/** Opens the profile whose shortcut started Flow. */
export async function openLaunchProfile(): Promise<void> {
  const id = await takeLaunchProfile();
  if (id) await openRequestedProfile(id);
}
