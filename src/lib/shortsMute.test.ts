// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SHORTS_MUTE_ATTR, useShortsMute, type ShortsMute } from "./shortsMute";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let mute: ShortsMute;

function Shorts() {
  mute = useShortsMute();
  return createElement(
    "div",
    null,
    createElement("button", { [SHORTS_MUTE_ATTR]: "", onClick: mute.toggle }, createElement("svg")),
    createElement("p", null, "the Short"),
  );
}

/** A finger on `element`: the press, then the click it ends in. */
const tap = (element: Element) =>
  act(() => {
    element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(createElement(Shorts)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("muting Shorts", () => {
  it("turns the sound on with the first tap on the button, and flips it with every further one", () => {
    const icon = host.querySelector("svg")!;
    const heard: boolean[] = [];
    for (let i = 0; i < 4; i += 1) {
      tap(icon);
      heard.push(!mute.muted);
    }
    expect(heard).toEqual([true, false, true, false]);
  });

  it("turns the sound on with a first tap elsewhere, which the button then mutes", () => {
    tap(host.querySelector("p")!);
    expect(mute.muted).toBe(false);
    tap(host.querySelector("button")!);
    expect(mute.muted).toBe(true);
    tap(host.querySelector("p")!);
    expect(mute.muted).toBe(true);
  });

  it("doesn't count the mute key twice when it is the first gesture", () => {
    const press = new KeyboardEvent("keydown", { key: "m", bubbles: true });
    act(() => {
      window.dispatchEvent(press);
      mute.toggleByKey(press);
    });
    expect(mute.muted).toBe(false);
    act(() => mute.toggleByKey(new KeyboardEvent("keydown", { key: "m" })));
    expect(mute.muted).toBe(true);
  });
});
