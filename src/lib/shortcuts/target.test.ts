import { afterEach, describe, expect, it, vi } from "vitest";

import { keyBelongsToTarget } from "./target";

function mountButton(): HTMLButtonElement {
  const button = document.createElement("button");
  document.body.append(button);
  return button;
}

const press = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key }));

function click(button: HTMLButtonElement) {
  button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  button.focus();
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("keyBelongsToTarget", () => {
  it("lets fields and sliders keep their own keys", () => {
    const input = document.createElement("input");
    expect(keyBelongsToTarget(input, "k")).toBe(true);
    const slider = document.createElement("div");
    slider.setAttribute("role", "slider");
    expect(keyBelongsToTarget(slider, "ArrowLeft")).toBe(true);
    expect(keyBelongsToTarget(slider, "k")).toBe(false);
  });

  it("gives Space and Enter to a button reached with the keyboard", () => {
    const button = mountButton();
    expect(keyBelongsToTarget(button, " ")).toBe(false);
    press("Tab");
    button.focus();
    expect(keyBelongsToTarget(button, " ")).toBe(true);
    expect(keyBelongsToTarget(button, "Enter")).toBe(true);
    expect(keyBelongsToTarget(button, "k")).toBe(false);
  });

  it("leaves Space to the player after a button is clicked, even once it shows focus", () => {
    const button = mountButton();
    click(button);
    // Chromium turns :focus-visible on at the first key press after a click.
    vi.spyOn(button, "matches").mockReturnValue(true);
    press(" ");
    expect(keyBelongsToTarget(button, " ")).toBe(false);
    expect(keyBelongsToTarget(button, "Enter")).toBe(false);
  });

  it("gives the keys back once the same button is reached with the keyboard", () => {
    const button = mountButton();
    click(button);
    button.blur();
    press("Tab");
    button.focus();
    expect(keyBelongsToTarget(button, " ")).toBe(true);
  });
});
