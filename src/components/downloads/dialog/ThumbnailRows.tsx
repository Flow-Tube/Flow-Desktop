import type { ThumbnailOption, ThumbnailSize } from "../../../lib/api/downloads";
import { IS_ADAPTIVE_LAYOUT } from "../../../lib/adaptive/runtime";
import { formatBytes } from "../../../lib/downloadOptions";
import { getString } from "../../../lib/i18n/index";
import type { StringKey } from "../../../lib/i18n/index";
import { thumbnailKey } from "../../../lib/useThumbnailDownload";

const SIZE_NAMES: Record<ThumbnailSize, StringKey> = {
  maxres: "download_thumbnail_size_maxres",
  wide: "download_thumbnail_size_maxres",
  standard: "download_thumbnail_size_standard",
  high: "download_thumbnail_size_high",
  medium: "download_thumbnail_size_medium",
  default: "download_thumbnail_size_default",
};

/** The thumbnail sizes of one format, as a radio list like the resolution rows. */
export function ThumbnailRows({
  rows,
  selectedKey,
  onSelect,
  onConfirm,
}: {
  rows: ThumbnailOption[];
  selectedKey: string;
  onSelect: (key: string) => void;
  onConfirm: () => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={getString("download_thumbnail_sizes")}
      className={
        IS_ADAPTIVE_LAYOUT
          ? "flex flex-col gap-[2px] overflow-hidden rounded-3xl"
          : "overflow-hidden rounded-xl border border-outline-soft"
      }
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const index = rows.findIndex((row) => thumbnailKey(row) === selectedKey);
        const next = rows[index + (event.key === "ArrowDown" ? 1 : -1)];
        if (next) onSelect(thumbnailKey(next));
      }}
    >
      {rows.map((row) => {
        const key = thumbnailKey(row);
        const selected = key === selectedKey;
        // 640x480 and 480x360 are 4:3 frames with the video letterboxed inside.
        const letterboxed = row.width * 3 === row.height * 4;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(key)}
            onDoubleClick={onConfirm}
            className={
              IS_ADAPTIVE_LAYOUT
                ? `grid w-full grid-cols-[18px_96px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-start text-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
                    selected ? "bg-surface-row-hover" : "bg-surface-row"
                  }`
                : `grid w-full grid-cols-[18px_96px_minmax(0,1fr)_auto] items-center gap-3 border-t border-outline-soft px-3 py-2.5 text-start text-sm transition-colors duration-200 ease-out first:border-t-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
                    selected ? "bg-surface-container" : "hover:bg-surface-container-low"
                  }`
            }
          >
            <span
              aria-hidden
              className={`h-4 w-4 rounded-full ${
                selected ? "border-[5px] border-[var(--color-primary)]" : "border-[1.5px] border-chrome-neutral-500"
              }`}
            />
            <span className="font-mono font-medium tabular-nums text-chrome-neutral-100">
              {row.width} × {row.height}
            </span>
            <span className="truncate text-chrome-neutral-400">
              {getString(SIZE_NAMES[row.size])}
              {letterboxed ? ` · ${getString("download_thumbnail_letterboxed")}` : ""}
            </span>
            <span className="font-mono text-xs tabular-nums text-chrome-neutral-400">{formatBytes(row.bytes) ?? ""}</span>
          </button>
        );
      })}
    </div>
  );
}
