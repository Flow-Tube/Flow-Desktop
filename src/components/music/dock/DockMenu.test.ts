// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DOCK_MENU_TRIGGER, DockMenu } from "./DockMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
let root: Root;

beforeEach(() => {
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(onClose: () => void) {
  act(() =>
    root.render(
      createElement("div", null,
        createElement("button", { id: "trigger", ...DOCK_MENU_TRIGGER }, "Sleep timer"),
        createElement("button", { id: "elsewhere" }, "Queue"),
        createElement(DockMenu, { open: true, onClose, children: createElement("button", { id: "inside" }, "15 min") }),
      ),
    ),
  );
}

const press = (id: string) => act(() => host.querySelector(`#${id}`)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));

describe("DockMenu", () => {
  it("closes on a press outside it, but not inside it or on the button that toggles it", () => {
    const onClose = vi.fn();
    render(onClose);

    press("inside");
    press("trigger");
    expect(onClose).not.toHaveBeenCalled();

    press("elsewhere");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(onClose);
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
