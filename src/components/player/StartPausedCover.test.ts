// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { StartPausedCover } from "./StartPausedCover";
import { getString } from "../../lib/i18n/index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("shows the thumbnail and plays from its button", () => {
  const onPlay = vi.fn();
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(createElement(StartPausedCover, { poster: "https://example.test/t.jpg", compact: false, onPlay })));
  expect(host.querySelector("img")?.getAttribute("src")).toBe("https://example.test/t.jpg");
  act(() => host.querySelector<HTMLButtonElement>(`button[aria-label="${getString("play")}"]`)!.click());
  expect(onPlay).toHaveBeenCalledOnce();
  act(() => root.unmount());
});
