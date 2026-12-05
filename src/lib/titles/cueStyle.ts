import type { SubtitleStyle } from "../../store/usePlayerStore";
import { captionEdgeShadow, colorWithOpacity } from "../subtitleStyleCss";

const HEX = /^#[0-9a-f]{3,8}$/i;
const hex = (value: string, fallback: string) => (HEX.test(value) ? value : fallback);

/** The viewer's YouTube caption style for a video's own subtitle cues (`::cue`), scoped by `selector`. */
export function cueCss(selector: string, style: SubtitleStyle): string {
  const shadow = captionEdgeShadow(style.edgeType, hex(style.edgeColor, "#000000"));
  const opacity = Math.min(1, Math.max(0, Number(style.backgroundOpacity) || 0));
  const scale = Math.min(400, Math.max(25, Number(style.fontScale) || 100));
  const rules = [
    `color: ${hex(style.textColor, "#ffffff")}`,
    `background-color: ${colorWithOpacity(hex(style.backgroundColor, "#000000"), opacity)}`,
    `font-weight: ${style.isBold ? 700 : 500}`,
    `font-size: calc(max(18px, 3.4vh) * ${scale / 100})`,
    shadow ? `text-shadow: ${shadow}` : null,
  ].filter(Boolean);
  // Only checked colours and clamped numbers reach the sheet, never free text.
  return `${selector}::cue { ${rules.join("; ")}; }`;
}
