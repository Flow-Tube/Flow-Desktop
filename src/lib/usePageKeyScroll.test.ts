import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { usePageKeyScroll } from "./usePageKeyScroll";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function Page({ ownList }: { ownList: boolean }) {
  const pane = useRef<HTMLElement>(null);
  usePageKeyScroll(pane);
  return createElement(
    "div",
    null,
    createElement("a", { id: "rail", href: "#x" }),
    createElement("input", { id: "search" }),
    createElement(
      "main",
      { ref: pane, id: "pane", style: { overflowY: ownList ? "hidden" : "auto" } },
      createElement("button", { id: "card" }),
      createElement("nav", { id: "tabs", style: { overflowY: "auto" } }),
      createElement("div", { id: "list", style: { overflowY: "auto" } }),
    ),
  );
}

const byId = (id: string) => document.getElementById(id)!;
const press = (key: string, init: KeyboardEventInit = {}) =>
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
const size = (id: string, width: number) => {
  for (const [name, value] of Object.entries({ clientWidth: width, clientHeight: 500, scrollHeight: 2000 })) {
    Object.defineProperty(byId(id), name, { configurable: true, value });
  }
};
const show = (ownList = false) => {
  act(() => root.render(createElement(Page, { ownList })));
  size("tabs", 200);
  size("list", 800);
};

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

describe("usePageKeyScroll", () => {
  it("focuses the page on the first scroll key", () => {
    show();
    press("k");
    expect(document.activeElement).toBe(document.body);
    press("ArrowDown");
    expect(document.activeElement).toBe(byId("pane"));
  });

  it("focuses the page's own list where the pane doesn't scroll, not its smaller menu", () => {
    show(true);
    press("PageDown");
    expect(document.activeElement).toBe(byId("list"));
  });

  it("takes focus from a rail link that was clicked, not from one reached with Tab", () => {
    show();
    const rail = byId("rail");
    rail.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    rail.focus();
    press("ArrowDown");
    expect(document.activeElement).toBe(byId("pane"));
    press("Tab");
    rail.focus();
    press("ArrowDown");
    expect(document.activeElement).toBe(rail);
  });

  it("leaves a field, a card, a dialog and key combinations alone", () => {
    show();
    press("ArrowDown", { ctrlKey: true });
    expect(document.activeElement).toBe(document.body);
    for (const id of ["search", "card"]) {
      byId(id).focus();
      press("ArrowDown");
      expect(document.activeElement).toBe(byId(id));
    }
    byId("card").blur();
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    press("ArrowDown");
    expect(document.activeElement).toBe(document.body);
  });
});
