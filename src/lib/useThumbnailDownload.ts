import { useEffect, useMemo, useState } from "react";
import {
  getThumbnailOptions,
  revealSavedThumbnail,
  saveThumbnail,
  type ThumbnailFormat,
  type ThumbnailOption,
} from "./api/downloads";
import { getBackendErrorMessage } from "./api/errors";
import { getString } from "./i18n/index";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { useUiStore } from "../store/useUiStore";

/** A row's key: a size in one format. */
export const thumbnailKey = (option: Pick<ThumbnailOption, "size" | "format">) => `${option.size}.${option.format}`;

/**
 * The download dialog's Thumbnail mode (#966). The sizes load the first time the mode is
 * opened, so a video download never waits on them. A saved image is a plain file: it gets
 * no download record and no Recap entry.
 */
export function useThumbnailDownload(videoId: string | null, active: boolean) {
  const [options, setOptions] = useState<ThumbnailOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [format, setFormat] = useState<ThumbnailFormat>("jpg");
  const [selectedKey, setSelectedKey] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOptions(null);
    setFailed(false);
    setFormat("jpg");
    setSelectedKey("");
    setFolder(null);
    setError(null);
  }, [videoId]);

  useEffect(() => {
    if (!active || !videoId || options) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    getThumbnailOptions(videoId)
      .then((next) => {
        if (!cancelled) setOptions(next);
      })
      .catch((reason) => {
        if (cancelled) return;
        console.warn("Failed to list thumbnail sizes", reason);
        setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, videoId, options, attempt]);

  const rows = useMemo(() => (options ?? []).filter((option) => option.format === format), [options, format]);
  const formats = useMemo(
    () => (["jpg", "webp"] as const).filter((each) => options?.some((option) => option.format === each)),
    [options],
  );

  // A new format keeps the picked size when it has it, else the largest.
  useEffect(() => {
    if (rows.some((row) => thumbnailKey(row) === selectedKey)) return;
    const pickedSize = selectedKey.split(".")[0];
    const next = rows.find((row) => row.size === pickedSize) ?? rows[0];
    setSelectedKey(next ? thumbnailKey(next) : "");
  }, [rows, selectedKey]);

  const selected = rows.find((row) => thumbnailKey(row) === selectedKey) ?? null;
  const defaultFolder = useAppSettingsStore((state) => state.values[SETTINGS.THUMBNAIL_DOWNLOAD_LOCATION] || "");

  const save = async (fileName: string): Promise<boolean> => {
    if (!videoId || !selected) return false;
    setSaving(true);
    setError(null);
    try {
      const saved = await saveThumbnail({
        videoId,
        size: selected.size,
        format: selected.format,
        directory: folder ?? (defaultFolder || undefined),
        fileName,
      });
      useUiStore.getState().showToast({
        variant: "success",
        message: getString("download_thumbnail_saved"),
        actions: [
          {
            label: getString("download_show_in_folder"),
            onSelect: () => void revealSavedThumbnail(saved.token).catch(() => {}),
          },
        ],
      });
      return true;
    } catch (reason) {
      setError(getBackendErrorMessage(reason));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return {
    defaultFolder,
    error,
    failed,
    folder,
    format,
    formats,
    loading,
    retry: () => {
      setOptions(null);
      setAttempt((value) => value + 1);
    },
    rows,
    save,
    saving,
    selected,
    selectedKey,
    setFolder,
    setFormat,
    setSelectedKey,
  };
}
