import { getString, type StringKey } from "../i18n/index";
import { parseChord } from "./chord";
import { NO_OVERRIDES, type ShortcutOverrides } from "./bindings";
import { commandKeys, type ShortcutCommand } from "./command";

const NAMED_KEYS: Record<string, StringKey> = {
  " ": "keyboard_key_space",
  escape: "keyboard_key_escape",
  home: "keyboard_key_home",
  end: "keyboard_key_end",
};

const KEY_FACES: Record<string, string> = {
  arrowleft: "←",
  arrowright: "→",
  arrowup: "↑",
  arrowdown: "↓",
  tab: "Tab",
  enter: "Enter",
  backspace: "Backspace",
  delete: "Delete",
  pageup: "Page Up",
  pagedown: "Page Down",
};

function keyFace(key: string): string {
  const named = NAMED_KEYS[key];
  if (named) return getString(named);
  return KEY_FACES[key] ?? key.toUpperCase();
}

/**
 * How a chord reads on this platform's keyboard: "⇧⌘N" on macOS, as in its menus, and
 * "Ctrl + Shift + N" elsewhere.
 */
export function chordCaption(text: string, isMac: boolean): string {
  const parts = text.trim().split(/\s+/);
  if (parts.length === 2) return getString("keyboard_key_then", chordCaption(parts[0]!, isMac), chordCaption(parts[1]!, isMac));
  const chord = parseChord(text);
  if (!chord) return text;
  const face = keyFace(chord.key);
  if (isMac) {
    const ctrl = chord.ctrl ? "⌃" : "";
    const alt = chord.alt ? "⌥" : "";
    const shift = chord.shift ? "⇧" : "";
    const command = chord.mod || chord.meta ? "⌘" : "";
    return `${ctrl}${alt}${shift}${command}${face}`;
  }
  let caption = chord.shift ? getString("keyboard_key_shift_plus", face) : face;
  if (chord.alt) caption = `Alt + ${caption}`;
  if (chord.meta) caption = `Win + ${caption}`;
  if (chord.ctrl || chord.mod) caption = `Ctrl + ${caption}`;
  return caption;
}

export interface ShortcutRow {
  id: string;
  label: string;
  caps: string[];
}

const SHORTEST_RUN = 3;

/**
 * One cap for a row of digits held with the same modifiers, such as "0 to 9" or "Ctrl + 1 to 8".
 * Null for any other keys.
 */
export function digitRunCaption(keys: readonly string[], isMac: boolean): string | null {
  const [first, last] = [keys[0], keys[keys.length - 1]];
  if (!first || !last || keys.length < SHORTEST_RUN || !/(^|\+)\d$/.test(first)) return null;
  const modifiers = first.slice(0, -1);
  const start = Number(first.slice(-1));
  if (!keys.every((key, index) => key === `${modifiers}${start + index}`)) return null;
  return getString("keyboard_key_range", chordCaption(first, isMac), last.slice(-1));
}

export function shortcutRows(
  commands: readonly ShortcutCommand<unknown>[],
  isMac: boolean,
  overrides: ShortcutOverrides = NO_OVERRIDES,
): ShortcutRow[] {
  return commands.map((command) => {
    const keys = commandKeys(command, isMac, overrides);
    const run = digitRunCaption(keys, isMac);
    return {
      id: command.id,
      label: getString(command.label),
      caps: run ? [run] : keys.map((key) => chordCaption(key, isMac)),
    };
  });
}
