import { useState } from "react";

const WIDTH = 420;
const HEIGHT = 120;
const CORNER = 4;
const GAP = 2;

/** One part of every bar, stacked in order from the baseline up. */
export interface BarStack {
  values: number[];
  /** A `fill-*` token. */
  fill: string;
}

interface BarStripProps {
  /** Each slot's whole value: the bar's height, and what the readout says. */
  values: number[];
  /** Splits each bar into parts that add up to its value. Without them, a bar is one piece. */
  stacks?: BarStack[];
  /** What each bar is, read out with its value on hover. */
  labels: string[];
  /** Text under the bars; an empty string leaves that slot blank. */
  axis?: string[];
  highlight?: number | null;
  format: (value: number) => string;
  /** Shown under the chart while no bar is hovered. */
  caption?: string;
  ariaLabel: string;
  onSelect?: (index: number) => void;
}

/** A bar part from `bottom` up `height`; only the top part of a bar is rounded. */
function barPath(x: number, width: number, height: number, bottom = HEIGHT, rounded = true): string {
  const r = rounded ? Math.min(CORNER, width / 2, height) : 0;
  const top = bottom - height;
  return `M${x} ${bottom}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + width - r}Q${x + width} ${top} ${x + width} ${top + r}V${bottom}Z`;
}

function stackedBar(index: number, x: number, width: number, peak: number, stacks: BarStack[], active: boolean) {
  const parts = stacks.filter((stack) => (stack.values[index] ?? 0) > 0);
  let bottom = HEIGHT;
  return (
    <g className={active ? undefined : "opacity-40"}>
      {parts.map((stack, part) => {
        const height = ((stack.values[index] ?? 0) / peak) * HEIGHT;
        const path = barPath(x, width, height, bottom, part === parts.length - 1);
        bottom -= height;
        return <path key={stack.fill} d={path} className={stack.fill} />;
      })}
    </g>
  );
}

/** One bar per slot on a shared baseline, drawn to scale; a slot at zero draws no bar. */
export function BarStrip({ values, stacks, labels, axis, highlight, format, caption, ariaLabel, onSelect }: BarStripProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const peak = Math.max(...values, 0);
  const slot = WIDTH / Math.max(values.length, 1);
  const barWidth = Math.max(slot - GAP, 1) * (values.length > 16 ? 1 : 0.7);
  const active = hovered ?? highlight ?? null;
  const readout = hovered !== null ? `${labels[hovered]} · ${format(values[hovered] ?? 0)}` : caption;

  return (
    <div className="flex flex-col gap-1.5">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={ariaLabel} className="block h-auto w-full" onMouseLeave={() => setHovered(null)}>
        <line x1={0} x2={WIDTH} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} className="stroke-outline-variant" />
        {values.map((value, index) => {
          const height = peak > 0 ? (value / peak) * HEIGHT : 0;
          const x = index * slot + (slot - barWidth) / 2;
          return (
            <g key={index}>
              {height > 0 &&
                (stacks ? (
                  stackedBar(index, x, barWidth, peak, stacks, index === active)
                ) : (
                  <path d={barPath(x, barWidth, height)} className={index === active ? "fill-primary" : "fill-primary/40"} />
                ))}
              <rect
                x={index * slot}
                y={0}
                width={slot}
                height={HEIGHT}
                fill="transparent"
                className={onSelect ? "cursor-pointer" : undefined}
                onMouseEnter={() => setHovered(index)}
                onClick={onSelect ? () => onSelect(index) : undefined}
              />
            </g>
          );
        })}
      </svg>
      {axis && (
        <div className="grid text-xs tabular-nums text-on-surface-variant" style={{ gridTemplateColumns: `repeat(${axis.length}, minmax(0, 1fr))` }}>
          {axis.map((text, index) =>
            onSelect ? (
              <button
                key={index}
                type="button"
                onClick={() => onSelect(index)}
                className="rounded-md py-0.5 text-center transition-colors duration-200 ease-out hover:bg-surface-container-highest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {text}
              </button>
            ) : (
              <span key={index} className="overflow-visible whitespace-nowrap text-center">{text}</span>
            ),
          )}
        </div>
      )}
      <p className="min-h-5 text-sm tabular-nums text-on-surface-variant">{readout}</p>
    </div>
  );
}
