import React from "react";
import {
  usePlayerStore,
  DEFAULT_SUBTITLE_STYLE,
  SUBTITLE_FONT_SCALES,
  type SubtitleEdgeType,
  type SubtitleStyle,
} from "../../store/usePlayerStore";
import { Undo2 } from "lucide-react";
import { getString } from "../../lib/i18n/index";
import { captionEdgeShadow, colorWithOpacity } from "../../lib/subtitleStyleCss";

const textColors = [
  "#FFFFFF", // White
  "#FFF59D", // Yellow
  "#80DEEA", // Cyan
  "#A5D6A7", // Green
  "#FFCC80", // Orange
  "#F8BBD0", // Pink
];

const backgroundColors = [
  "#000000", // Black
  "#1F2937", // Dark Gray
  "#263238", // Slate
  "#4E342E", // Brown
  "#102A43", // Navy
  "#37474F", // Blue Gray
];

const EDGE_STYLES = [
  { value: "none", label: "subtitle_edge_none" },
  { value: "outline", label: "subtitle_edge_outline" },
  { value: "drop_shadow", label: "subtitle_edge_drop_shadow" },
  { value: "raised", label: "subtitle_edge_raised" },
  { value: "depressed", label: "subtitle_edge_depressed" },
] as const satisfies readonly { value: SubtitleEdgeType; label: string }[];

function ColorChoices({
  label,
  colors,
  value,
  onChange,
}: {
  label: string;
  colors: readonly string[];
  value: string;
  onChange: (color: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="text-xs font-semibold text-chrome-zinc-300">{label}</div>
      <div className="flex flex-wrap items-center gap-2.5">
        {colors.map((color) => (
          <button
            key={color}
            type="button"
            onClick={() => onChange(color)}
            className="relative w-8 h-8 rounded-full border border-chrome-white/10 transition-transform active:scale-95 shadow-md hover:scale-105"
            style={{ backgroundColor: color }}
          >
            {value.toLowerCase() === color.toLowerCase() && (
              <span className="absolute inset-0 rounded-full border-2 border-primary scale-110 shadow-lg shadow-primary/30" />
            )}
          </button>
        ))}
        <input
          type="color"
          aria-label={getString("subtitle_custom_color")}
          title={getString("subtitle_custom_color")}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-8 w-8 cursor-pointer rounded-full border border-chrome-white/10 bg-transparent"
        />
      </div>
    </div>
  );
}

export const SubtitleCustomizer: React.FC = () => {
  const subtitleStyle = usePlayerStore((s) => s.subtitleStyle);
  const setSubtitleStyle = usePlayerStore((s) => s.setSubtitleStyle);

  const handleUpdate = (updated: Partial<SubtitleStyle>) => {
    setSubtitleStyle({
      ...subtitleStyle,
      ...updated,
    });
  };

  const handleReset = () => {
    setSubtitleStyle(DEFAULT_SUBTITLE_STYLE);
  };

  const bgRgba = colorWithOpacity(subtitleStyle.backgroundColor, subtitleStyle.backgroundOpacity);
  const scaleIndex = Math.max(0, SUBTITLE_FONT_SCALES.indexOf(subtitleStyle.fontScale));

  return (
    <div className="flex flex-col gap-4 p-1 select-none">
      {/* Live Preview Box */}
      <div className="relative flex flex-col justify-end items-center h-28 w-full rounded-lg bg-chrome-zinc-950/80 border border-chrome-white/5 overflow-hidden pattern-grid">
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-20 text-[10px] text-chrome-zinc-500 font-mono">
          PREVIEW BOUNDS
        </div>
        <div
          className="mb-4 px-3 py-1.5 rounded text-center transition-all duration-150"
          style={{
            backgroundColor: bgRgba,
            color: subtitleStyle.textColor,
            // The real size follows the player; the preview only shows the relative size, kept inside its box.
            fontSize: `${Math.min(32, (16 * subtitleStyle.fontScale) / 100)}px`,
            fontWeight: subtitleStyle.isBold ? "700" : "500",
            lineHeight: "1.35",
            textShadow: captionEdgeShadow(subtitleStyle.edgeType, subtitleStyle.edgeColor),
            outline: subtitleStyle.windowOpacity > 0
              ? `0.5em solid ${colorWithOpacity(subtitleStyle.windowColor, subtitleStyle.windowOpacity)}`
              : undefined,
            boxShadow: "0 10px 25px -5px color-mix(in srgb, var(--color-chrome-black) 50%, transparent)",
          }}
        >
          {getString("ios_subtitle_preview")}
        </div>
      </div>

      {/* Font Size Slider */}
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between items-center text-xs font-semibold text-chrome-zinc-300">
          <span>{getString('settings_font_size')}</span>
          <span className="text-chrome-red-400 font-mono">{subtitleStyle.fontScale}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={SUBTITLE_FONT_SCALES.length - 1}
          step={1}
          value={scaleIndex}
          onChange={(e) => handleUpdate({ fontScale: SUBTITLE_FONT_SCALES[Number(e.target.value)] ?? DEFAULT_SUBTITLE_STYLE.fontScale })}
          className="w-full h-1 bg-chrome-zinc-800 rounded-lg appearance-none cursor-pointer accent-primary"
        />
      </div>

      {/* Position Slider */}
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between items-center text-xs font-semibold text-chrome-zinc-300">
          <span>{getString('player_bottom_position')}</span>
          <span className="text-chrome-red-400 font-mono">{subtitleStyle.bottomOffset}%</span>
        </div>
        <input
          type="range"
          min={2}
          max={30}
          step={0.5}
          value={subtitleStyle.bottomOffset}
          onChange={(e) => handleUpdate({ bottomOffset: Number(e.target.value) })}
          className="w-full h-1 bg-chrome-zinc-800 rounded-lg appearance-none cursor-pointer accent-primary"
        />
        <p className="text-xs text-chrome-zinc-400">{getString("subtitles_drag_hint")}</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between items-center text-xs font-semibold text-chrome-zinc-300">
          <span>{getString('subtitle_fullscreen_position')}</span>
          <span className="text-chrome-red-400 font-mono">{subtitleStyle.fullscreenBottomOffset}%</span>
        </div>
        <input
          type="range"
          min={2}
          max={30}
          step={0.5}
          value={subtitleStyle.fullscreenBottomOffset}
          onChange={(e) => handleUpdate({ fullscreenBottomOffset: Number(e.target.value) })}
          className="w-full h-1 bg-chrome-zinc-800 rounded-lg appearance-none cursor-pointer accent-primary"
        />
      </div>

      <ColorChoices
        label={getString('player_text_color')}
        colors={textColors}
        value={subtitleStyle.textColor}
        onChange={(textColor) => handleUpdate({ textColor })}
      />

      <ColorChoices
        label={getString('player_background_color')}
        colors={backgroundColors}
        value={subtitleStyle.backgroundColor}
        onChange={(backgroundColor) => handleUpdate({ backgroundColor })}
      />

      {/* Background Opacity Slider */}
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between items-center text-xs font-semibold text-chrome-zinc-300">
          <span>{getString('player_background_opacity')}</span>
          <span className="text-chrome-red-400 font-mono">
            {Math.round(subtitleStyle.backgroundOpacity * 100)}%
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={subtitleStyle.backgroundOpacity}
          onChange={(e) => handleUpdate({ backgroundOpacity: Number(e.target.value) })}
          className="w-full h-1 bg-chrome-zinc-800 rounded-lg appearance-none cursor-pointer accent-primary"
        />
      </div>

      <ColorChoices
        label={getString('subtitle_window_color')}
        colors={backgroundColors}
        value={subtitleStyle.windowColor}
        onChange={(windowColor) => handleUpdate({ windowColor })}
      />

      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between items-center text-xs font-semibold text-chrome-zinc-300">
          <span>{getString('subtitle_window_opacity')}</span>
          <span className="text-chrome-red-400 font-mono">{Math.round(subtitleStyle.windowOpacity * 100)}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={subtitleStyle.windowOpacity}
          onChange={(e) => handleUpdate({ windowOpacity: Number(e.target.value) })}
          className="w-full h-1 bg-chrome-zinc-800 rounded-lg appearance-none cursor-pointer accent-primary"
        />
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-xs font-semibold text-chrome-zinc-300">{getString('subtitle_edge_style')}</div>
        <div className="flex flex-wrap gap-1.5">
          {EDGE_STYLES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={subtitleStyle.edgeType === value}
              onClick={() => handleUpdate({ edgeType: value })}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors duration-200 ease-out ${
                subtitleStyle.edgeType === value
                  ? "bg-chrome-white text-chrome-black"
                  : "bg-chrome-white/10 text-chrome-zinc-200 hover:bg-chrome-white/15"
              }`}
            >
              {getString(label)}
            </button>
          ))}
        </div>
      </div>

      {subtitleStyle.edgeType !== "none" && (
        <ColorChoices
          label={getString('subtitle_edge_color')}
          colors={backgroundColors}
          value={subtitleStyle.edgeColor}
          onChange={(edgeColor) => handleUpdate({ edgeColor })}
        />
      )}

      {/* Bold Text Switch Row */}
      <div className="flex justify-between items-center py-1">
        <span className="text-xs font-semibold text-chrome-zinc-300">{getString('player_bold_text')}</span>
        <button
          type="button"
          onClick={() => handleUpdate({ isBold: !subtitleStyle.isBold })}
          className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
            subtitleStyle.isBold ? "bg-primary" : "bg-chrome-zinc-700"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-chrome-white shadow ring-0 transition duration-200 ease-in-out ${
              subtitleStyle.isBold ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      {/* Reset Action */}
      <button
        type="button"
        onClick={handleReset}
        className="mt-2 flex h-9 items-center justify-center gap-2 rounded-md border border-chrome-white/10 bg-chrome-white/5 text-xs font-bold text-chrome-zinc-200 transition-colors hover:bg-chrome-white/10 hover:text-chrome-white"
      >
        <Undo2 size={14} />
        {getString("ios_subtitle_reset")}
      </button>
    </div>
  );
};
