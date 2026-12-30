import { profileColorClasses, profileInitial } from "../../components/ui/ProfileAvatar";
import type { Profile } from "../api/profiles";

// The size the backend accepts, which is the largest picture in an .ico.
const SIZE = 256;

function drawPhoto(context: CanvasRenderingContext2D, photo: HTMLImageElement): void {
  const side = Math.min(photo.naturalWidth, photo.naturalHeight);
  const left = (photo.naturalWidth - side) / 2;
  const top = (photo.naturalHeight - side) / 2;
  context.drawImage(photo, left, top, side, side, 0, 0, SIZE, SIZE);
}

/** The profile's avatar as `ProfileAvatar` shows it, as a base64 PNG for its shortcut. */
export async function drawShortcutIcon(profile: Profile, name: string, photoSrc?: string): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas to draw the shortcut icon on");

  // The colours are theme tokens, so they are read from an element that has the avatar's classes.
  const probe = document.createElement("span");
  probe.className = `hidden ${profileColorClasses(profile.colorKey)}`;
  document.body.appendChild(probe);
  const { backgroundColor, color, fontFamily } = getComputedStyle(probe);
  probe.remove();

  context.beginPath();
  context.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2);
  context.clip();
  context.fillStyle = backgroundColor;
  context.fillRect(0, 0, SIZE, SIZE);

  if (profile.avatar.kind === "photo" && photoSrc) {
    const photo = new Image();
    photo.src = photoSrc;
    await photo.decode();
    drawPhoto(context, photo);
  } else {
    const glyph = profile.avatar.kind === "emoji" && profile.avatar.emoji ? profile.avatar.emoji : profileInitial(name);
    context.fillStyle = color;
    context.font = `600 ${SIZE / 2}px ${fontFamily}`;
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    const { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = context.measureText(glyph);
    context.fillText(glyph, SIZE / 2, (SIZE + ascent - descent) / 2);
  }
  return canvas.toDataURL("image/png").split(",")[1] ?? "";
}
