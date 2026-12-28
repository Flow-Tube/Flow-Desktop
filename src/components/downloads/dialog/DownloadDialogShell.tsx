import { useEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Download, Folder, Loader2, X } from "lucide-react";

import { getString } from "../../../lib/i18n/index";
import { IS_ADAPTIVE_LAYOUT } from "../../../lib/adaptive/runtime";
import { useProxiedImageUrl } from "../../../lib/useProxiedImageUrl";
import { Button } from "../../ui/Button";
import { TextInput } from "../../ui/TextInput";
import { DOWNLOAD_SURFACE_SPRING } from "../surface";

const IOS_GLASS_BUTTON =
  "border border-chrome-white/15 bg-chrome-white/12 shadow-[inset_0_1px_0_rgb(255_255_255/0.16)] backdrop-blur-xl";

export function DialogFrame({
  children,
  onClose,
  width = "max-w-[560px]",
}: {
  children: ReactNode;
  onClose: () => void;
  width?: string;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // An open menu inside the dialog claims Escape first.
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (IS_ADAPTIVE_LAYOUT) {
    return (
      <div className="pointer-events-none fixed inset-0 z-[120] grid place-items-end sm:place-items-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0, scale: 0.98, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 12 }}
          transition={DOWNLOAD_SURFACE_SPRING}
          className={`pointer-events-auto flex max-h-full w-full ${width} flex-col overflow-hidden rounded-3xl border border-chrome-white/12 bg-background shadow-2xl`}
        >
          {children}
        </motion.div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[120] grid place-items-center p-5">
      <motion.div
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 6 }}
        transition={DOWNLOAD_SURFACE_SPRING}
        className={`pointer-events-auto flex max-h-[calc(100vh-40px)] w-full ${width} flex-col overflow-hidden rounded-2xl border border-outline-soft bg-surface`}
      >
        {children}
      </motion.div>
    </div>
  );
}

/** The item being downloaded: its artwork, title and credit line. */
export function DialogHeader({
  artwork,
  shape,
  fallbackIcon,
  title,
  subtitle,
  meta,
  badge,
  onClose,
}: {
  artwork: string | null | undefined;
  shape: "landscape" | "square";
  fallbackIcon: ReactNode;
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  badge?: string | null;
  onClose: () => void;
}) {
  const src = useProxiedImageUrl(artwork);
  const [broken, setBroken] = useState(false);
  const frame = shape === "landscape" ? "aspect-video w-32" : "aspect-square w-[88px]";

  if (IS_ADAPTIVE_LAYOUT) {
    const mobileFrame = shape === "landscape" ? "aspect-video w-28" : "aspect-square w-16";
    return (
      <>
        <header className="relative grid h-14 shrink-0 place-items-center border-b border-chrome-white/12 bg-surface-container-low/75 px-14 backdrop-blur-xl">
          <h2 className="max-w-full truncate text-[17px] font-bold text-chrome-neutral-100">
            {getString("download")}
          </h2>
          <button
            type="button"
            aria-label={getString("close")}
            onClick={onClose}
            className={`absolute end-3 top-2 grid h-10 w-10 place-items-center rounded-full text-chrome-neutral-100 active:scale-95 ${IOS_GLASS_BUTTON}`}
          >
            <X size={18} />
          </button>
        </header>
        <div className="shrink-0 px-3.5 pt-3.5">
          <div className="flex items-center gap-3.5 rounded-3xl bg-surface-row p-3">
            <div className={`relative shrink-0 overflow-hidden rounded-2xl bg-surface-container-high ${mobileFrame}`}>
              {src && !broken ? (
                <img src={src} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />
              ) : (
                <div className="grid h-full w-full place-items-center text-chrome-neutral-500">{fallbackIcon}</div>
              )}
              {badge ? (
                <span className="absolute bottom-1 end-1 rounded-md bg-chrome-black/75 px-1.5 py-0.5 font-mono text-[10px] text-chrome-white">
                  {badge}
                </span>
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <p dir="auto" className="line-clamp-2 text-[15px] font-semibold leading-snug text-chrome-neutral-100">{title}</p>
              {subtitle ? <p dir="auto" className="mt-0.5 truncate text-xs text-chrome-neutral-400">{subtitle}</p> : null}
              {meta ? <p className="mt-0.5 truncate font-mono text-[11px] text-chrome-neutral-500">{meta}</p> : null}
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="flex items-start gap-4 px-5 pb-4 pt-5">
      <div className={`relative shrink-0 overflow-hidden rounded-xl bg-surface-container-high ${frame}`}>
        {src && !broken ? (
          <img src={src} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />
        ) : (
          <div className="grid h-full w-full place-items-center text-chrome-neutral-500">{fallbackIcon}</div>
        )}
        {badge ? (
          <span className="absolute bottom-1.5 end-1.5 rounded-md bg-chrome-black/75 px-1.5 py-0.5 font-mono text-[10px] text-chrome-white">
            {badge}
          </span>
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <h2 dir="auto" className="line-clamp-2 text-base font-semibold leading-snug text-chrome-neutral-100">{title}</h2>
        {subtitle ? <p dir="auto" className="mt-1 truncate text-sm text-chrome-neutral-400">{subtitle}</p> : null}
        {meta ? <p className="mt-0.5 truncate font-mono text-xs text-chrome-neutral-500">{meta}</p> : null}
      </div>
      <button
        type="button"
        aria-label={getString("close")}
        onClick={onClose}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100"
      >
        <X size={18} />
      </button>
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  if (IS_ADAPTIVE_LAYOUT) {
    return <span className="block px-3 text-[13px] font-semibold text-primary">{children}</span>;
  }
  return (
    <span className="text-[11px] font-semibold uppercase tracking-widest text-chrome-neutral-500">{children}</span>
  );
}

/** The last segment of a folder path, so the footer stays one line. */
function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.slice(-2).join(" › ") || path;
}

/** File name (editable in place), destination folder, and the actions. */
export function DialogFooter({
  fileName,
  extension,
  onRename,
  folder,
  onChangeFolder,
  sizeLabel,
  primaryLabel,
  starting,
  disabled,
  onCancel,
  onSubmit,
}: {
  fileName: string;
  extension?: string;
  onRename?: (name: string) => void;
  folder: string;
  onChangeFolder: () => void;
  sizeLabel?: string | null;
  primaryLabel?: string;
  starting: boolean;
  disabled: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const [editing, setEditing] = useState(false);

  if (IS_ADAPTIVE_LAYOUT) {
    return (
      <div className="shrink-0 space-y-3 border-t border-chrome-white/10 bg-surface-container-low/80 px-3.5 py-3 backdrop-blur-xl">
        <div className="flex flex-col gap-[2px] overflow-hidden rounded-3xl">
          <div className="bg-surface-row px-4 py-2.5">
            {editing && onRename ? (
              <TextInput
                value={fileName}
                onChange={onRename}
                autoFocus
                onBlur={() => setEditing(false)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") setEditing(false);
                }}
                className="h-8 w-full"
                aria-label={getString("download_file_name")}
              />
            ) : (
              <button
                type="button"
                disabled={!onRename}
                onClick={() => setEditing(true)}
                title={onRename ? getString("download_rename") : undefined}
                className="block w-full truncate text-start text-sm font-medium text-chrome-neutral-100"
              >
                {fileName}
                {extension ? <span className="text-chrome-neutral-500">.{extension}</span> : null}
              </button>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 bg-surface-row px-4 py-2 text-xs text-chrome-neutral-400">
            <span className="flex min-w-0 items-center gap-1.5">
              <Folder size={13} className="shrink-0 text-chrome-neutral-400" />
              <span className="truncate" title={folder}>{folderName(folder)}</span>
            </span>
            <button
              type="button"
              onClick={onChangeFolder}
              className="shrink-0 rounded-full bg-surface-container-high px-2.5 py-1 text-xs font-medium text-chrome-neutral-100 active:scale-95"
            >
              {getString("download_folder_change")}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onCancel} className="h-11 rounded-full px-4">
            {getString("cancel")}
          </Button>
          <Button onClick={onSubmit} disabled={disabled || starting} className="h-11 flex-1 rounded-full">
            {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download size={16} />}
            {primaryLabel ?? getString("download")}
            {sizeLabel ? <span className="font-mono text-xs opacity-85">{sizeLabel}</span> : null}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-outline-soft bg-surface-container-low px-5 py-3">
      <div className="min-w-0 flex-1">
        {editing && onRename ? (
          <TextInput
            value={fileName}
            onChange={onRename}
            autoFocus
            onBlur={() => setEditing(false)}
            onKeyDown={(event) => {
              if (event.key === "Enter") setEditing(false);
            }}
            className="h-8 w-full"
            aria-label={getString("download_file_name")}
          />
        ) : (
          <button
            type="button"
            disabled={!onRename}
            onClick={() => setEditing(true)}
            title={onRename ? getString("download_rename") : undefined}
            className="block max-w-full truncate text-start text-sm text-chrome-neutral-200 enabled:hover:text-chrome-neutral-100"
          >
            {fileName}
            {extension ? <span className="text-chrome-neutral-500">.{extension}</span> : null}
          </button>
        )}
        <div className="mt-0.5 flex items-center gap-1 text-xs text-chrome-neutral-500">
          <Folder size={12} />
          <span className="truncate" title={folder}>{folderName(folder)}</span>
          <span aria-hidden>·</span>
          <button
            type="button"
            onClick={onChangeFolder}
            className="font-medium text-chrome-neutral-400 underline-offset-2 transition-colors hover:text-chrome-neutral-100 hover:underline"
          >
            {getString("download_folder_change")}
          </button>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={onCancel}>{getString("cancel")}</Button>
        <Button onClick={onSubmit} disabled={disabled || starting}>
          {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download size={16} />}
          {primaryLabel ?? getString("download")}
          {sizeLabel ? <span className="font-mono text-xs opacity-80">{sizeLabel}</span> : null}
        </Button>
      </div>
    </div>
  );
}

/** Rows standing in for a list that is still loading. */
export function SkeletonRows({ count = 5 }: { count?: number }) {
  if (IS_ADAPTIVE_LAYOUT) {
    return (
      <div className="flex flex-col gap-[2px] overflow-hidden rounded-3xl">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="flex items-center gap-3 bg-surface-row px-4 py-3.5">
            <div className="h-4 w-4 rounded-full bg-surface-container-high" />
            <div className="h-3 w-14 rounded bg-surface-container-high" />
            <div className="h-3 flex-1 rounded bg-surface-container" />
            <div className="h-3 w-16 rounded bg-surface-container-high" />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-xl border border-outline-soft">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3 border-t border-outline-soft px-3 py-3 first:border-t-0">
          <div className="h-4 w-4 rounded-full bg-surface-container-high" />
          <div className="h-3 w-14 rounded bg-surface-container-high" />
          <div className="h-3 flex-1 rounded bg-surface-container" />
          <div className="h-3 w-16 rounded bg-surface-container-high" />
        </div>
      ))}
    </div>
  );
}
