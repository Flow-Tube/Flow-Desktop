// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerErrorInfo } from "../../lib/playerError";
import { MobilePlayerError } from "./MobilePlayerError";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ERROR = { title: "It stopped", hint: "Try again", retryable: true, canOpenInBrowser: true } as PlayerErrorInfo;

let host: HTMLElement;
let root: Root;
const buttons = () => [...host.querySelectorAll("button")];
const render = (props: Partial<Parameters<typeof MobilePlayerError>[0]>) =>
  act(() => root.render(createElement(MobilePlayerError, { error: ERROR, ...props })));

beforeEach(() => {
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

describe("a playback error on a phone", () => {
  it("shows the whole text and every action", () => {
    const onRetry = vi.fn();
    render({ onRetry, onCopyLogs: vi.fn(), onOpenInBrowser: vi.fn(), variant: "compact" });
    expect(host.querySelector("h2")?.textContent).toBe("It stopped");
    expect(host.querySelector("p")?.className).not.toContain("truncate");
    expect(buttons()).toHaveLength(3);
    act(() => buttons()[0]!.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("keeps the logs behind an icon over the video, so that the actions take one row", () => {
    render({ onRetry: vi.fn(), onCopyLogs: vi.fn(), onOpenInBrowser: vi.fn() });
    const logs = buttons()[1]!;
    expect(logs.textContent).toBe("");
    expect(logs.getAttribute("aria-label")).toBe("Copy logs");
  });

  it("leaves out what can't help", () => {
    render({ error: { ...ERROR, retryable: false, canOpenInBrowser: false }, onRetry: vi.fn(), onOpenInBrowser: vi.fn() });
    expect(buttons()).toHaveLength(0);
  });
});
