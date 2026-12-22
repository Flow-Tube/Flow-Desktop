import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { SETTINGS } from "../../lib/settings/schema";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { MarqueeText } from "./MarqueeText";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mockWidths(host: HTMLElement, clientWidth: number, scrollWidth: number) {
  Object.defineProperty(host, "clientWidth", { configurable: true, value: clientWidth });
  Object.defineProperty(host, "scrollWidth", { configurable: true, value: scrollWidth });
  const inner = host.firstElementChild as HTMLElement | null;
  if (inner) Object.defineProperty(inner, "scrollWidth", { configurable: true, value: scrollWidth });
}

describe("MarqueeText", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    useAppSettingsStore.setState({ values: {} });
  });

  it("activates marquee animation when enabled and text overflows, and truncates when disabled", async () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.SCROLLING_TEXT]: "true" } });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(MarqueeText, { as: "div" }, "A very long song title that overflows the player width"));
    });

    const host = container.firstElementChild as HTMLElement;
    mockWidths(host, 120, 260);
    await act(async () => {
      root.render(createElement(MarqueeText, { as: "div" }, "A very long song title that overflows the player width!"));
    });
    expect(host.className).toContain("flow-marquee-host");
    expect((host.firstElementChild as HTMLElement).style.getPropertyValue("--flow-marquee-offset")).toBe("-140px");

    await act(async () => {
      useAppSettingsStore.setState({ values: { [SETTINGS.SCROLLING_TEXT]: "false" } });
    });
    expect(host.className).toContain("truncate");
    expect(host.className).not.toContain("flow-marquee-host");

    act(() => root.unmount());
  });
});
