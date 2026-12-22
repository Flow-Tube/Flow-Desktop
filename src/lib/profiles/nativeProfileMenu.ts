import { profileColorClasses, profileInitial } from "../../components/ui/ProfileAvatar";
import type { Profile } from "../api/profiles";
import { getString } from "../i18n/index";
import { NATIVE_TOP_BAR_HEIGHT_VAR, readCssPxVar } from "../nativeGlass";
import { pickFromNativeMenu } from "../nativeMenus";
import type { GlassMenuSection } from "../nativePlayerGlass";
import { profileDisplayName } from "./display";

const AVATAR_PIXELS = 84;
/** The top bar's side margin, and the breathing room under it that its height includes. */
const BAR_MARGIN = 12;
const BAR_BREATHING = 8;

/** Pages that a phone reaches from here instead of the sidebar. */
const LINKS = [
  { to: "/feed", symbol: "sparkles", label: "sidebar_flowneuron" },
  { to: "/sync", symbol: "arrow.triangle.2.circlepath", label: "sidebar_sync" },
  { to: "/sponsorblock", symbol: "puzzlepiece.extension", label: "sidebar_extensions" },
  { to: "/support", symbol: "heart", label: "sidebar_support" },
] as const;

function loadPhoto(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const photo = new Image();
    photo.onload = () => resolve(photo);
    photo.onerror = () => reject(new Error("The profile photo could not be read"));
    photo.src = source;
  });
}

/** The colours behind a profile's Tailwind classes, for drawing outside the page. */
function avatarColors(colorKey: string): { fill: string; ink: string } {
  const probe = document.createElement("span");
  probe.className = `${profileColorClasses(colorKey)} hidden`;
  document.body.append(probe);
  const { backgroundColor, color } = getComputedStyle(probe);
  probe.remove();
  return { fill: backgroundColor, ink: color };
}

/** ProfileAvatar as a picture: a system menu can't show the page's own. */
async function drawAvatar(profile: Profile, photoSource: string | undefined): Promise<string | undefined> {
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_PIXELS;
  canvas.height = AVATAR_PIXELS;
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  const middle = AVATAR_PIXELS / 2;
  const { fill, ink } = avatarColors(profile.colorKey);
  context.beginPath();
  context.arc(middle, middle, middle, 0, Math.PI * 2);
  context.clip();
  context.fillStyle = fill;
  context.fillRect(0, 0, AVATAR_PIXELS, AVATAR_PIXELS);
  const photo = profile.avatar.kind === "photo" && photoSource ? await loadPhoto(photoSource).catch(() => null) : null;
  if (photo) {
    const scale = Math.max(AVATAR_PIXELS / photo.naturalWidth, AVATAR_PIXELS / photo.naturalHeight);
    const width = photo.naturalWidth * scale;
    const height = photo.naturalHeight * scale;
    context.drawImage(photo, middle - width / 2, middle - height / 2, width, height);
  } else {
    const emoji = profile.avatar.kind === "emoji" ? profile.avatar.emoji : undefined;
    context.fillStyle = ink;
    context.font = `600 ${AVATAR_PIXELS * 0.48}px -apple-system, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(emoji || profileInitial(profileDisplayName(profile)), middle, middle + AVATAR_PIXELS * 0.03);
  }
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return undefined;
  }
}

interface ProfileMenuOptions {
  profiles: readonly Profile[];
  photos: Record<string, string>;
  activeId: string;
  canAdd: boolean;
  onSwitch: (profile: Profile) => void;
  onAdd: () => void;
  onManage: () => void;
  onOpenPage: (path: string) => void;
}

/** The profile menu on iOS, as a system menu under the top bar's profile button. */
export async function openNativeProfileMenu(options: ProfileMenuOptions): Promise<void> {
  const ordered = [...options.profiles].sort((a, b) => Number(b.id === options.activeId) - Number(a.id === options.activeId));
  const people = await Promise.all(
    ordered.map(async (profile) => ({
      id: `profile-${profile.id}`,
      label: profileDisplayName(profile),
      image: await drawAvatar(profile, options.photos[profile.id]),
      checked: profile.id === options.activeId,
      onSelect: () => {
        if (profile.id !== options.activeId) options.onSwitch(profile);
      },
    })),
  );
  const sections: GlassMenuSection[] = [
    { items: people },
    {
      items: [
        { id: "profile-add", label: getString("profiles_add"), symbol: "plus", disabled: !options.canAdd, onSelect: options.onAdd },
        { id: "profile-manage", label: getString("profiles_manage"), symbol: "person.2", onSelect: options.onManage },
      ],
    },
    {
      items: LINKS.map(({ to, symbol, label }) => ({
        id: `profile-page-${to}`,
        label: getString(label),
        symbol,
        onSelect: () => options.onOpenPage(to),
      })),
    },
  ];
  const barBottom = readCssPxVar(NATIVE_TOP_BAR_HEIGHT_VAR) - BAR_BREATHING;
  const pick = await pickFromNativeMenu({
    title: getString("profiles_menu_footer"),
    sections,
    from: { x: window.innerWidth - BAR_MARGIN - 48, y: barBottom + 6, w: 48, h: 1 },
  });
  pick?.();
}
