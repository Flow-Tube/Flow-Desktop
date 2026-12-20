// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const applied = vi.hoisted(() => [] as unknown[]);
vi.mock("./musicKeyActions", () => ({ applyMusicKeyAction: (action: unknown) => applied.push(action) }));
vi.mock("./usePreference", () => ({ useNumberPref: () => [10] }));

const { useMusicPlayerKeyboard } = await import("./useMusicPlayerKeyboard");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe() {
  useMusicPlayerKeyboard(true, () => false);
  return null;
}

const space = () => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));

afterEach(() => {
  applied.length = 0;
  document.body.replaceChildren();
});

describe("useMusicPlayerKeyboard", () => {
  it("plays and pauses on Space, but leaves the key to a dialog on top", async () => {
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Probe)));
    space();
    expect(applied).toHaveLength(1);

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    space();
    expect(applied).toHaveLength(1);
    act(() => root.unmount());
  });
});
