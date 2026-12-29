/**
 * A dialog on top keeps every key, even while focus is still outside it, so a player behind it never
 * acts on a key meant for the dialog.
 */
export function modalDialogOpen(): boolean {
  return document.querySelector('[aria-modal="true"]:not([aria-hidden="true"])') !== null;
}

/** Typing in a field, or a focused control that owns the key itself, keeps the key. */
export function keyBelongsToTarget(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  // A slider uses the arrows itself; a button uses Space.
  if (target.getAttribute("role") === "slider" && key.startsWith("Arrow")) return true;
  if ((tag === "BUTTON" || target.getAttribute("role") === "button") && (key === " " || key === "Enter")) {
    return keyboardFocused.has(target);
  }
  return false;
}

/*
 * A button clicked with the mouse keeps focus in Chromium and WebKitGTK, and Space would press it
 * again, so Space there still plays or pauses. Only a button reached from the keyboard keeps its
 * keys. `:focus-visible` can't tell the two apart: Chromium turns it on for a clicked button at the
 * first key press, before the shortcut handlers run (#934). So how focus arrived is recorded when it
 * arrives.
 */
let lastInput: "keyboard" | "pointer" = "keyboard";
const keyboardFocused = new WeakSet<Element>();

function trackFocusOrigin(doc: Document) {
  const fromPointer = () => {
    lastInput = "pointer";
  };
  doc.addEventListener("pointerdown", fromPointer, true);
  doc.addEventListener("mousedown", fromPointer, true);
  doc.addEventListener(
    "keydown",
    () => {
      lastInput = "keyboard";
    },
    true,
  );
  doc.addEventListener(
    "focusin",
    (event) => {
      if (!(event.target instanceof Element)) return;
      if (lastInput === "keyboard") keyboardFocused.add(event.target);
      else keyboardFocused.delete(event.target);
    },
    true,
  );
}

/** Whether focus reached the element from the keyboard, not by a click. */
export function keyboardFocusedElement(element: Element): boolean {
  return keyboardFocused.has(element);
}

if (typeof document !== "undefined") trackFocusOrigin(document);
