import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { curveLevel } from "../../../lib/audio/eq/graphPoints";
import { GraphicEq } from "../../../lib/audio/eq/limits";
import { band, type EqBand } from "../../../lib/audio/eq/models";
import { EqResponseGraph, type EqResponseGraphProps } from "./EqResponseGraph";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WIDTH = 600;
const HEIGHT = 180;
const RANGE = 15;
// The curve from the #1085 screenshot.
const reported = GraphicEq.curveOf([9.5, 7.5, 0, 12, 0, 12, -9, 0, 12, 0]).bands;

let host: HTMLDivElement;
let root: Root;

const yOf = (db: number) => HEIGHT / 2 - (Math.max(-RANGE, Math.min(RANGE, db)) / RANGE) * (HEIGHT / 2 - 6);
const levelAtY = (y: number) => ((HEIGHT / 2 - y) / (HEIGHT / 2 - 6)) * RANGE;

function render(props: Partial<EqResponseGraphProps> & { bands: readonly EqBand[] }) {
  act(() => {
    root.render(createElement(EqResponseGraph, { height: HEIGHT, rangeDb: RANGE, ariaLabel: "graph", ...props }));
  });
  const svg = host.querySelector("svg")!;
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: WIDTH, height: HEIGHT, right: WIDTH, bottom: HEIGHT, x: 0, y: 0, toJSON: () => ({}) });
  return svg;
}

const pointer = (target: Element, type: string, x: number, y: number) =>
  act(() => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
  });

describe("EqResponseGraph", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    Element.prototype.setPointerCapture = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => WIDTH });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("puts every point on the curve, not at its own gain (#1085)", () => {
    render({ bands: reported, handles: reported.map((b) => ({ band: b, verticalOnly: true })) });
    const circles = host.querySelectorAll("circle");
    expect(circles).toHaveLength(10);
    reported.forEach((b, i) => {
      expect(Number(circles[i]!.getAttribute("cy"))).toBeCloseTo(yOf(curveLevel(reported, b.frequency)), 3);
    });
    // The 500 Hz slider is at 0, but its neighbours lift the curve there to about +4.8 dB.
    expect(levelAtY(Number(circles[4]!.getAttribute("cy")))).toBeGreaterThan(4.5);
  });

  it("drags a graphic point so the curve follows the pointer, without a jump when grabbed off centre", () => {
    const onDrag = vi.fn();
    render({ bands: reported, handles: reported.map((b) => ({ band: b, verticalOnly: true })), onDrag });
    const point = host.querySelectorAll("circle")[4]!;
    const cx = Number(point.getAttribute("cx"));
    const cy = Number(point.getAttribute("cy"));
    // Grabbed 4 px below its centre, then moved to where the curve should read +1 dB.
    pointer(point, "pointerdown", cx, cy + 4);
    pointer(point, "pointermove", cx, yOf(1) + 4);
    const moved: EqBand = onDrag.mock.lastCall![1];
    const next = reported.map((b, i) => (i === 4 ? moved : b));
    expect(Math.abs(curveLevel(next, 500) - 1)).toBeLessThanOrEqual(0.25);
    expect(moved.frequency).toBe(500);
  });

  it("lets a parametric point land on the pointer at a new frequency", () => {
    const bands = [band(100, 6, 1), band(1_000, -4, 2, "HIGH_SHELF"), band(4_000, 3, 1)];
    const onDrag = vi.fn();
    render({ bands, handles: bands.map((b) => ({ band: b, verticalOnly: false })), onDrag });
    const point = host.querySelectorAll("circle")[2]!;
    const cx = Number(point.getAttribute("cx"));
    const cy = Number(point.getAttribute("cy"));
    pointer(point, "pointerdown", cx, cy);
    pointer(point, "pointermove", cx - 60, yOf(-2));
    const moved: EqBand = onDrag.mock.lastCall![1];
    const next = bands.map((b, i) => (i === 2 ? moved : b));
    expect(moved.frequency).toBeLessThan(4_000);
    expect(Math.abs(curveLevel(next, moved.frequency) - -2)).toBeLessThan(0.1);
  });

  it("moves a switched-off band sideways only", () => {
    const off = { ...band(1_000, 5), enabled: false };
    const onDrag = vi.fn();
    render({ bands: [], handles: [{ band: off, verticalOnly: false }], onDrag });
    const point = host.querySelector("circle")!;
    const cx = Number(point.getAttribute("cx"));
    pointer(point, "pointerdown", cx, yOf(0));
    pointer(point, "pointermove", cx + 40, yOf(9));
    const moved: EqBand = onDrag.mock.lastCall![1];
    expect(moved.gain).toBe(5);
    expect(moved.frequency).toBeGreaterThan(1_000);
  });

  it("adds a band where the double-click was, on top of the curve already there", () => {
    const bands = [band(1_000, 6, 1)];
    const onAddAt = vi.fn();
    const svg = render({ bands, handles: bands.map((b) => ({ band: b, verticalOnly: false })), onAddAt });
    act(() => {
      svg.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: WIDTH / 2, clientY: yOf(8) }));
    });
    const [frequency, gain] = onAddAt.mock.calls[0]!;
    expect(Math.abs(curveLevel([...bands, band(frequency, gain)], frequency) - 8)).toBeLessThan(0.1);
  });
  it("zooms out for a curve taller than the graph, and holds the scale during a drag", () => {
    const flat = GraphicEq.flatCurve().bands;
    const tall = GraphicEq.curveOf(Array(10).fill(12)).bands;
    const horizontal = () => Array.from(host.querySelectorAll("line")).filter((l) => l.getAttribute("x1") === "0").length;
    render({ bands: flat, handles: flat.map((b) => ({ band: b, verticalOnly: true })) });
    expect(horizontal()).toBe(5);

    // Mid-drag the curve grows past 15 dB, but the scale waits for the drag to end.
    const point = host.querySelectorAll("circle")[5]!;
    pointer(point, "pointerdown", Number(point.getAttribute("cx")), Number(point.getAttribute("cy")));
    render({ bands: tall, handles: tall.map((b) => ({ band: b, verticalOnly: true })) });
    expect(horizontal()).toBe(5);
    pointer(point, "pointerup", 0, 0);
    expect(horizontal()).toBe(3);
    // At 24 dB the tallest point, about +18.4 dB, sits inside the graph instead of on its edge.
    const top = Math.min(...Array.from(host.querySelectorAll("circle")).map((c) => Number(c.getAttribute("cy"))));
    expect(top).toBeGreaterThan(20);
  });
});
