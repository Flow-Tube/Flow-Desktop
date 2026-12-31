import {
  Bookmark,
  Check,
  Download,
  Link2,
  ListMusic,
  ListPlus,
  Loader2,
  MoreVertical,
  Pencil,
  Play,
  Plus,
  Save,
  Shuffle,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useState, type MouseEvent, type ReactNode } from "react";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { SoftBackdrop } from "../ui/SoftBackdrop";
import { AnchoredPortalMenu, type MenuAnchor } from "../ui/AnchoredPortalMenu";
import { getString } from "../../lib/i18n/index";
import type { PlaylistDetailsMeta } from "../../lib/usePlaylistDetails";
import { videoCountLabel } from "../../lib/playlistLibrary";
import { useVideoThumbnail } from "../../lib/useVideoThumbnail";
import { alignToEnd } from "../../lib/direction";
import { joinIsolated } from "../../lib/direction";

interface PlaylistAmbientHeaderProps {
  meta: PlaylistDetailsMeta;
  heroVideoId?: string | null;
  heroThumbnailUrl: string | null;
  onPlayAll: () => void;
  onShuffle: () => void;
  canPlay: boolean;
  onDownload?: () => void;
  downloadActive?: boolean;
  downloadComplete?: boolean;
  onAddToQueue?: () => void;
  onCopyLink?: () => void;
  onSaveToLibrary?: () => void;
  onRemoveFromLibrary?: () => void;
  onEdit?: () => void;
  onAddAll?: () => void;
  onExport?: () => void;
  hidesUnavailable?: boolean;
  isSaved?: boolean;
  isProtected?: boolean;
  isOwned?: boolean;
}

function PlaylistMenuItem({
  icon,
  label,
  onClick,
  destructive = false,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-sm transition-colors ${
        destructive
          ? "text-red-400 hover:bg-surface-container-highest"
          : "text-chrome-neutral-300 hover:bg-surface-container-highest hover:text-chrome-neutral-100"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function isUnknownOwner(name: string) {
  return name.trim().toLowerCase() === "unknown owner";
}

export function PlaylistAmbientHeader({
  meta,
  heroVideoId,
  heroThumbnailUrl,
  onPlayAll,
  onShuffle,
  canPlay,
  onDownload,
  downloadActive,
  downloadComplete,
  onAddToQueue,
  onCopyLink,
  onSaveToLibrary,
  onRemoveFromLibrary,
  onEdit,
  onAddAll,
  onExport,
  hidesUnavailable = false,
  isSaved = false,
  isProtected = false,
  isOwned = false,
}: PlaylistAmbientHeaderProps) {
  const { src: ambientSrc, onError: onThumbnailError } = useVideoThumbnail(
    heroVideoId,
    heroThumbnailUrl,
    "large",
  );
  const ownerLabel = isUnknownOwner(meta.channelName) ? null : meta.channelName;

  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const [dismissedUnavailable, setDismissedUnavailable] = useState(false);

  const toggleMenu = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setMenuAnchor((current) =>
      current ? null : { top: rect.bottom + 4, ...alignToEnd(rect) },
    );
  }, []);

  const runAction = useCallback((action?: () => void) => {
    setMenuAnchor(null);
    action?.();
  }, []);

  const canAddToQueue = canPlay && Boolean(onAddToQueue);
  const canCopyLink = !isProtected && Boolean(onCopyLink);
  const canSave = !isProtected && !isSaved && Boolean(onSaveToLibrary);
  const canRemove = !isProtected && isSaved && Boolean(onRemoveFromLibrary);
  const canEdit = isOwned && Boolean(onEdit);
  const canAddAll = canPlay && Boolean(onAddAll);
  const canExport = canPlay && Boolean(onExport);
  const canDownloadFromMenu = canSave && Boolean(onDownload);
  const showMenuDivider = (canEdit || canAddToQueue || canAddAll || canExport || canCopyLink || canDownloadFromMenu) && (canSave || canRemove);
  const hasMenuItems = canEdit || canAddToQueue || canAddAll || canExport || canCopyLink || canDownloadFromMenu || canSave || canRemove;

  const statsParts = [
    getString("download_playlist_label"),
    videoCountLabel(meta.videoCountText),
    meta.viewCountText,
    meta.updatedLabel,
  ].filter((part): part is string => Boolean(part?.trim()));

  return (
    <aside className="flex h-auto shrink-0 min-h-0 flex-col lg:h-full">
      <div className="relative flex h-auto min-h-0 w-full flex-col overflow-hidden px-4 pt-3 pb-4 lg:h-full lg:rounded-3xl lg:p-6">
        {ambientSrc ? (
          <>
            <SoftBackdrop
              src={ambientSrc}
              detail={12}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
              onError={onThumbnailError}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-chrome-black/15 via-[var(--color-surface)]/55 to-[var(--color-surface)]"
            />
          </>
        ) : (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-surface-container"
          />
        )}

        <div className="relative z-10 flex h-auto min-h-0 flex-col gap-4 lg:h-full lg:gap-6">
          <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-2xl bg-chrome-neutral-950 shadow-lg shadow-chrome-black/40">
            {ambientSrc ? (
              <img
                src={ambientSrc}
                alt={meta.title}
                className="h-full w-full object-cover"
                onError={onThumbnailError}
                decoding="async"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-chrome-neutral-500">
                {getString("download_playlist_label")}
              </div>
            )}
          </div>

          <div className="min-h-0 lg:flex-1">
            <h1 dir="auto" className="text-[22px] font-bold leading-tight tracking-tight text-chrome-neutral-100 sm:text-2xl lg:text-3xl">
              {meta.title}
            </h1>
            {ownerLabel ? (
              <p className="mt-1.5 text-sm font-medium text-chrome-neutral-100/90">
                {ownerLabel}
              </p>
            ) : null}
            {statsParts.length > 0 ? (
              <p className="mt-1 text-xs text-chrome-neutral-300/90 sm:text-sm">
                {joinIsolated(statsParts)}
              </p>
            ) : null}
            {isOwned && meta.description ? (
              <p dir="auto" className="mt-2 line-clamp-3 whitespace-pre-line text-sm text-chrome-neutral-300">
                {meta.description}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2.5 lg:hidden">
            <button
              type="button"
              disabled={!canPlay}
              onClick={onPlayAll}
              className="flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-chrome-neutral-100 px-5 text-sm font-semibold text-chrome-neutral-950 transition hover:opacity-90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45"
            >
              <Play size={18} fill="currentColor" className="shrink-0" />
              <span className="truncate">{getString("music_play_all")}</span>
            </button>
            <button
              type="button"
              disabled={!canPlay}
              onClick={onShuffle}
              aria-label={getString("shuffle")}
              title={getString("shuffle")}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-chrome-white/[0.14] text-chrome-neutral-100 backdrop-blur-md transition hover:bg-chrome-white/20 active:scale-95 disabled:pointer-events-none disabled:opacity-45"
            >
              <Shuffle size={18} />
            </button>
            {canSave ? (
              <button
                type="button"
                onClick={onSaveToLibrary}
                aria-label={getString("shorts_menu_save_to_library")}
                title={getString("shorts_menu_save_to_library")}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-chrome-white/[0.14] text-chrome-neutral-100 backdrop-blur-md transition hover:bg-chrome-white/20 active:scale-95"
              >
                <Bookmark size={18} />
              </button>
            ) : onDownload ? (
              <button
                type="button"
                onClick={onDownload}
                disabled={downloadActive}
                aria-label={getString("downloads_download_playlist")}
                title={getString(
                  downloadComplete
                    ? "downloaded"
                    : downloadActive
                      ? "downloads_downloading"
                      : "downloads_download_playlist",
                )}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-chrome-white/[0.14] text-chrome-neutral-100 backdrop-blur-md transition hover:bg-chrome-white/20 active:scale-95 disabled:pointer-events-none disabled:opacity-45"
              >
                {downloadActive ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : downloadComplete ? (
                  <Check size={18} className="text-[var(--color-primary)]" />
                ) : (
                  <Download size={18} />
                )}
              </button>
            ) : null}
            <button
              type="button"
              aria-label={getString('playlist_playlist_menu')}
              onClick={toggleMenu}
              disabled={!hasMenuItems}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-chrome-white/[0.14] text-chrome-neutral-100 backdrop-blur-md transition hover:bg-chrome-white/20 active:scale-95 disabled:pointer-events-none disabled:opacity-45"
            >
              <MoreVertical size={18} />
            </button>
          </div>

          {hidesUnavailable && !dismissedUnavailable ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-chrome-white/[0.08] px-3.5 py-2.5 text-xs text-chrome-neutral-200">
              <span>{getString("playlist_unavailable_hidden")}</span>
              <button
                type="button"
                onClick={() => setDismissedUnavailable(true)}
                aria-label={getString("close")}
                className="shrink-0 rounded-full p-1 text-chrome-neutral-300 transition hover:bg-chrome-white/10"
              >
                <X size={15} />
              </button>
            </div>
          ) : null}

          <div className="hidden shrink-0 items-center gap-2 lg:flex">
            <IconButton
              aria-label={getString("downloads_download_playlist")}
              title={getString(
                downloadComplete
                  ? "downloaded"
                  : downloadActive
                    ? "downloads_downloading"
                    : "downloads_download_playlist",
              )}
              onClick={onDownload}
              disabled={!onDownload || downloadActive}
            >
              {downloadActive ? (
                <Loader2 size={18} className="animate-spin" />
              ) : downloadComplete ? (
                <Check size={18} className="text-[var(--color-primary)]" />
              ) : (
                <Download size={18} />
              )}
            </IconButton>
            <IconButton
              aria-label={getString('playlist_playlist_menu')}
              onClick={toggleMenu}
              disabled={!hasMenuItems}
            >
              <MoreVertical size={18} />
            </IconButton>
          </div>

          {menuAnchor && hasMenuItems && (
            <AnchoredPortalMenu
              anchor={menuAnchor}
              onClose={() => setMenuAnchor(null)}
              className="z-50 w-56 rounded-xl border border-outline-soft bg-surface-container-high py-1.5"
            >
              {canEdit && (
                <PlaylistMenuItem
                  icon={<Pencil size={16} />}
                  label={getString("playlist_edit")}
                  onClick={() => runAction(onEdit)}
                />
              )}
              {canAddToQueue && (
                <PlaylistMenuItem
                  icon={<ListPlus size={16} />}
                  label={getString('music_add_to_queue')}
                  onClick={() => runAction(onAddToQueue)}
                />
              )}
              {canDownloadFromMenu && (
                <PlaylistMenuItem
                  icon={<Download size={16} />}
                  label={getString("downloads_download_playlist")}
                  onClick={() => runAction(onDownload)}
                />
              )}
              {canAddAll && (
                <PlaylistMenuItem
                  icon={<ListMusic size={16} />}
                  label={getString(isOwned ? "playlist_merge" : "playlist_add_all")}
                  onClick={() => runAction(onAddAll)}
                />
              )}
              {canExport && (
                <PlaylistMenuItem
                  icon={<Save size={16} />}
                  label={getString("playlist_export")}
                  onClick={() => runAction(onExport)}
                />
              )}
              {canCopyLink && (
                <PlaylistMenuItem
                  icon={<Link2 size={16} />}
                  label={getString('shorts_menu_copy_link')}
                  onClick={() => runAction(onCopyLink)}
                />
              )}
              {showMenuDivider && (
                <div className="my-1 h-px bg-chrome-neutral-800" />
              )}
              {canSave && (
                <PlaylistMenuItem
                  icon={<Plus size={16} />}
                  label={getString('shorts_menu_save_to_library')}
                  onClick={() => runAction(onSaveToLibrary)}
                />
              )}
              {canRemove && (
                <PlaylistMenuItem
                  icon={<Trash2 size={16} />}
                  label={isOwned ? "Delete playlist" : "Remove from library"}
                  destructive
                  onClick={() => runAction(onRemoveFromLibrary)}
                />
              )}
            </AnchoredPortalMenu>
          )}

          <div className="hidden shrink-0 flex-wrap items-center gap-3 lg:flex">
            <Button
              size="lg"
              disabled={!canPlay}
              onClick={onPlayAll}
              className="!bg-chrome-neutral-100 !text-chrome-neutral-950 hover:!opacity-90"
            >
              <Play size={18} fill="currentColor" />
              {getString("music_play_all")}
            </Button>
            <Button
              variant="tonal"
              size="lg"
              disabled={!canPlay}
              onClick={onShuffle}
            >
              <Shuffle size={18} />
              {getString("shuffle")}
            </Button>
          </div>
        </div>
      </div>
    </aside>
  );
}
