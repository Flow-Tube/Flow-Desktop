import { useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";

import { fractionOf, frequencyAt } from "../../../lib/audio/eq/filterMath";
import { curveLevel, curvePoints, fittingRange, gainForLevel, gridLines } from "../../../lib/audio/eq/graphPoints";
import { useElementWidth } from "../../../lib/useElementWidth";
import { GraphicEq } from "../../../lib/audio/eq/limits";
import { EqLimits, type EqBand } from "../../../lib/audio/eq/models";

const POINTS = 160;
const LABELS: [number, string][] = [
  [31, "31"],
  [125, "125"],
  [500, "500"],
  [2_000, "2k"],
  [8_000, "8k"],
  [16_000, "16k"],
];

export interface EqGraphHandle {
  band: EqBand;
  /** Graphic sliders only move up and down. */
  verticalOnly: boolean;
}

export interface EqResponseGraphProps {
  /** Every filter that shapes the sound, bass boost included. */
  bands: readonly EqBand[];
  /** Draggable points; none for the read-only mini graph. */
  handles?: readonly EqGraphHandle[];
  selected?: number | null;
  height?: number;
  /** The dB range at the top and bottom edge; it widens when the curve is taller. */
  rangeDb?: number;
  onSelect?: (index: number) => void;
  /** A point moved; the band it now describes. */
  onDrag?: (index: number, band: EqBand) => void;
  onDragEnd?: () => void;
  onAddAt?: (frequency: number, gain: number) => void;
  ariaLabel: string;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** The equalizer's frequency response, drawn from the same maths that sets the filters. */
export function EqResponseGraph({
  bands,
  handles = [],
  selected = null,
  height = 180,
  rangeDb: baseRange = 15,
  onSelect,
  onDrag,
  onDragEnd,
  onAddAt,
  ariaLabel,
}: EqResponseGraphProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  // Where the pointer was on the point when the drag began, so the point doesn't jump to it.
  const grab = useRef({ fraction: 0, level: 0 });
  // Drawn at its real pixel size, so points stay round and labels unstretched.
  const width = useElementWidth(svgRef, 600);
  const fitting = useMemo(() => fittingRange(bands, baseRange), [bands, baseRange]);
  // The scale holds still during a drag, so the curve never slides under the pointer.
  const heldRange = useRef(fitting);
  if (dragging === null) heldRange.current = fitting;
  const rangeDb = heldRange.current;

  const xOf = (frequency: number) => fractionOf(frequency) * width;
  const yOf = (db: number) => height / 2 - (clamp(db, -rangeDb, rangeDb) / rangeDb) * (height / 2 - 6);

  const path = useMemo(
    () =>
      curvePoints(bands, POINTS)
        .map(({ fraction, level }, i) => `${i === 0 ? "M" : "L"}${(fraction * width).toFixed(1)},${yOf(level).toFixed(1)}`)
        .join(""),
    [bands, width, height, rangeDb],
  );

  /** The pointer as a place on the axis and a level in dB. The level runs past the edges while a drag holds the pointer. */
  const pointerAt = (event: { clientX: number; clientY: number }) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return null;
    const y = (event.clientY - rect.top) / rect.height;
    return {
      fraction: (event.clientX - rect.left) / rect.width,
      level: ((0.5 - y) * 2 * rangeDb * height) / (height - 12),
    };
  };

  const startDrag = (index: number, event: PointerEvent) => {
    const band = handles[index]?.band;
    const at = pointerAt(event);
    if (!band || !at) return;
    grab.current = { fraction: at.fraction - fractionOf(band.frequency), level: at.level - curveLevel(bands, band.frequency) };
  };

  const moveHandle = (index: number, event: PointerEvent) => {
    const handle = handles[index];
    const at = pointerAt(event);
    if (!handle || !at || !onDrag) return;
    const { band } = handle;
    const frequency = handle.verticalOnly
      ? band.frequency
      : Math.round(frequencyAt(clamp(at.fraction - grab.current.fraction, 0, 1)));
    const wanted = gainForLevel(bands, band, frequency, at.level - grab.current.level);
    // A band whose gain can't move the curve (switched off, or a low or high pass) only slides sideways.
    if (wanted === null) {
      if (!handle.verticalOnly) onDrag(index, { ...band, frequency });
      return;
    }
    if (handle.verticalOnly) {
      const step = GraphicEq.STEP;
      const gain = clamp(Math.round(wanted / step) * step, -GraphicEq.MAX_GAIN, GraphicEq.MAX_GAIN);
      onDrag(index, { ...band, gain: gain + 0 });
      return;
    }
    const gain = clamp(Math.round(wanted * 10) / 10, EqLimits.MIN_GAIN, EqLimits.MAX_GAIN);
    onDrag(index, { ...band, frequency, gain: gain + 0 });
  };

  /** The handle a press on `index` takes: the selected one when both sit under the pointer. */
  const pressed = (index: number, event: PointerEvent) => {
    const chosen = selected === null ? undefined : handles[selected];
    const at = pointerAt(event);
    if (!chosen || selected === index || !at) return index;
    const dx = (at.fraction - fractionOf(chosen.band.frequency)) * width;
    const dy = yOf(at.level) - yOf(curveLevel(bands, chosen.band.frequency));
    return Math.hypot(dx, dy) <= 7 ? selected! : index;
  };

  // The wheel widens or narrows the selected band, on the same log scale as its Q slider.
  const onWheel = (index: number, event: WheelEvent) => {
    const handle = handles[index];
    if (!handle || handle.verticalOnly || !onDrag) return;
    const factor = Math.pow(1.1, event.deltaY > 0 ? -1 : 1);
    onDrag(index, { ...handle.band, q: clamp(handle.band.q * factor, EqLimits.MIN_Q, EqLimits.MAX_Q) });
    onDragEnd?.();
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className="block w-full touch-none select-none"
      style={{ height }}
      onDoubleClick={(event) => {
        const at = onAddAt ? pointerAt(event) : null;
        if (!at) return;
        const frequency = Math.round(frequencyAt(clamp(at.fraction, 0, 1)));
        // A new peak brings the curve to where the click was.
        const gain = clamp(at.level - curveLevel(bands, frequency), EqLimits.MIN_GAIN, EqLimits.MAX_GAIN);
        onAddAt?.(frequency, Math.round(gain * 10) / 10 + 0);
      }}
    >
      {gridLines(rangeDb).map((db) => (
          <line
            key={db}
            x1={0}
            x2={width}
            y1={yOf(db)}
            y2={yOf(db)}
            style={{ stroke: "var(--color-chrome-neutral-800)", strokeWidth: db === 0 ? 1.5 : 1 }}
          />
        ))}
      {LABELS.map(([f, label]) => (
        <g key={f}>
          <line
            x1={xOf(f)}
            x2={xOf(f)}
            y1={0}
            y2={height}
            style={{ stroke: "var(--color-chrome-neutral-800)", strokeWidth: 1 }}
          />
          {height >= 120 && (
            <text
              x={xOf(f) + 4}
              y={height - 6}
              style={{ fill: "var(--color-chrome-neutral-500)", fontSize: 11 }}
            >
              {label}
            </text>
          )}
        </g>
      ))}
      <path
        d={path}
        fill="none"
        style={{ stroke: "var(--color-primary)", strokeWidth: 2 }}
      />
      {handles.map((handle, index) => {
        const { band } = handle;
        const active = index === selected || index === dragging;
        return (
          <circle
            key={index}
            cx={xOf(band.frequency)}
            cy={yOf(curveLevel(bands, band.frequency))}
            r={active ? 7 : 5}
            className="cursor-grab"
            style={{
              fill: band.enabled ? "var(--color-primary)" : "var(--color-chrome-neutral-600)",
              stroke: "var(--color-surface-container)",
              strokeWidth: 2,
            }}
            onPointerDown={(event) => {
              event.stopPropagation();
              (event.target as Element).setPointerCapture(event.pointerId);
              const taken = pressed(index, event);
              startDrag(taken, event);
              setDragging(taken);
              onSelect?.(taken);
            }}
            onPointerMove={(event) => {
              if (dragging !== null) moveHandle(dragging, event);
            }}
            onPointerUp={() => {
              if (dragging === null) return;
              setDragging(null);
              onDragEnd?.();
            }}
            onPointerCancel={() => {
              setDragging(null);
              onDragEnd?.();
            }}
            onWheel={(event) => onWheel(index, event)}
            onDoubleClick={(event) => event.stopPropagation()}
          />
        );
      })}
    </svg>
  );
}
