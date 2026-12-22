// @vitest-environment jsdom
import { act, createElement, createRef, useEffect, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Like the real hook, the frame loop starts once per mount, on the canvas it finds then.
const drawnOn: (HTMLCanvasElement | null)[] = [];
vi.mock("../../lib/ambient/useAmbientFrame", () => ({
  useAmbientFrame: (_video: unknown, canvasRef: RefObject<HTMLCanvasElement | null>) => {
    useEffect(() => {
      drawnOn.push(canvasRef.current);
    }, [canvasRef]);
  },
}));
vi.mock("../../lib/useTheme", () => ({ useTheme: () => ({ variant: "dark" }) }));

import { AmbientGlow } from "./AmbientGlow";
import { AmbientGlowHostContext } from "./ambientGlowHost";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const player = document.createElement("div");
const host = document.createElement("div");
let root: Root;

beforeEach(() => {
  document.body.append(player, host);
  root = createRoot(player);
});

afterEach(() => {
  act(() => root.unmount());
  player.remove();
  host.remove();
});

function render(spread: boolean, glowHost: HTMLElement | null) {
  const glow = createElement(AmbientGlow, { videoRef: createRef<HTMLVideoElement>(), intensity: 1, spread });
  act(() => root.render(createElement(AmbientGlowHostContext.Provider, { value: glowHost }, glow)));
}

const glowIn = (el: Element) => el.querySelector("[data-player-ambient]") !== null;

describe("AmbientGlow", () => {
  it("draws a spreading glow in the Watch page's layer under the text", () => {
    render(true, host);
    expect(glowIn(host)).toBe(true);
    expect(glowIn(player)).toBe(false);
  });

  it("keeps a glow that only fills the player's bars inside the player", () => {
    render(false, host);
    expect(glowIn(player)).toBe(true);
    expect(glowIn(host)).toBe(false);
  });

  it("draws on the canvas in the layer when the layer appears after the player", () => {
    render(true, null);
    render(true, host);
    const canvas = drawnOn[drawnOn.length - 1];
    expect(canvas?.isConnected).toBe(true);
    expect(host.contains(canvas ?? null)).toBe(true);
  });

  it("stays inside the player where there is no layer, as in the mini player", () => {
    render(true, null);
    expect(glowIn(player)).toBe(true);
  });
});
