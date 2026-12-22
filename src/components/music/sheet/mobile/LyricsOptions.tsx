import { useEffect, useRef, useState } from "react";

import { getString } from "../../../../lib/i18n/index";
import { isLocalMediaId } from "../../../../lib/localMediaId";
import type { LyricsAlign } from "../../../../lib/lyrics/display/presentation";
import { cleanTitle } from "../../../../lib/lyrics/matching";
import { lyricsSourceLabel } from "../../../../lib/lyrics/offline";
import { currentLyricsText, useLyricsActions } from "../../../../lib/lyrics/useLyricsActions";
import { lyricsBackgroundOptions, useLyricsBackground } from "../../../../lib/lyrics/useLyricsCover";
import { lyricsAnimationOptions, lyricsGlowOptions, useLyricsAnimation, useLyricsGlow } from "../../../../lib/lyrics/useLyricsLook";
import { closeNativeGlassSheet, useNativeGlassSheet, type GlassButton, type GlassSheetRow } from "../../../../lib/nativePlayerGlass";
import { SETTINGS } from "../../../../lib/settings/schema";
import { canKeepScreenOn } from "../../../../lib/useKeepScreenOn";
import { useBoolPref, usePreference } from "../../../../lib/usePreference";
import { useLyricsStore } from "../../../../store/useLyricsStore";
import type { SongItem } from "../../../../types/music";
import { LyricsEditDialog } from "../../lyrics/LyricsEditDialog";
import { LyricsShareDialog } from "../../lyrics/LyricsShareDialog";
import { LyricsSourcesDialog } from "../../lyrics/LyricsSourcesDialog";
import { LyricsSyncDialog } from "../../lyrics/LyricsSyncDialog";
import { SheetBackdrop } from "./SheetBackdrop";

const SHEET_HEIGHT = 440;
const SYNC_STEP_MS = 100;

const isAlign = (value: string): value is LyricsAlign => value === "left" || value === "center" || value === "right";
const seconds = (ms: number): string => `${ms > 0 ? "+" : ""}${(ms / 1000).toFixed(1)}`;

interface LyricsOptionsProps {
  track: SongItem;
  open: boolean;
  dark: boolean;
  onClose: () => void;
}

/** The lyrics options sheet and the dialogs its buttons lead to. */
export function LyricsOptions({ track, open, dark, onClose }: LyricsOptionsProps) {
  const [shareOpen, setShareOpen] = useState(false);
  const [editText, setEditText] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<string[] | null>(null);
  const [align] = usePreference(SETTINGS.LYRICS_TEXT_ALIGN);
  const providerName = useLyricsStore((s) => s.providerName);
  const candidates = useLyricsStore((s) => s.candidates);
  const isBrowsing = useLyricsStore((s) => s.isBrowsing);
  const sourcesOpen = useLyricsStore((s) => s.sourcesOpen);
  const request = useLyricsStore((s) => s.request);
  const { browseCandidates, closeSources, applyCandidate, applyEdited, deleteOwn, resetSyncOffset } = useLyricsStore.getState();

  // The lyrics hold still under these dialogs; under the sheet they go on, to show each change.
  const dialogOpen = sourcesOpen || shareOpen || editText !== null || syncing !== null;
  useEffect(() => {
    if (!dialogOpen) return;
    useLyricsStore.getState().setCovered(true);
    return () => useLyricsStore.getState().setCovered(false);
  }, [dialogOpen]);

  return (
    <>
      {open && <LyricsSheet track={track} dark={dark} onClose={onClose} onEdit={setEditText} onShare={() => setShareOpen(true)} />}
      {sourcesOpen && request && (
        <LyricsSourcesDialog
          candidates={candidates}
          isBrowsing={isBrowsing}
          currentProviderName={providerName}
          initialTitle={cleanTitle(request.title)}
          initialArtist={request.artist}
          onSearch={browseCandidates}
          onDeleteOwn={deleteOwn}
          onSelect={(candidate) => {
            applyCandidate(candidate);
            closeSources();
          }}
          onClose={closeSources}
        />
      )}
      {editText !== null && (
        <LyricsEditDialog
          initialText={editText}
          onApply={applyEdited}
          onSync={isLocalMediaId(track.videoId ?? track.id) ? null : setSyncing}
          onClose={() => setEditText(null)}
        />
      )}
      {syncing !== null && (
        <LyricsSyncDialog
          lines={syncing}
          onSave={(lrc) => {
            // The taps were made against the song itself, so no nudge belongs on top of them.
            applyEdited(lrc);
            resetSyncOffset();
          }}
          onClose={() => setSyncing(null)}
        />
      )}
      {shareOpen && <LyricsShareDialog track={track} initialAlign={isAlign(align) ? align : "center"} onClose={() => setShareOpen(false)} />}
    </>
  );
}

interface LyricsSheetProps {
  track: SongItem;
  dark: boolean;
  onClose: () => void;
  onEdit: (text: string) => void;
  onShare: () => void;
}

function LyricsSheet({ track, dark, onClose, onEdit, onShare }: LyricsSheetProps) {
  const providerName = useLyricsStore((s) => s.providerName);
  const hasLyrics = useLyricsStore((s) => s.entries.length > 0 || !!s.plain?.trim());
  const syncOffsetMs = useLyricsStore((s) => s.syncOffsetMs);
  const { refresh, openSources, adjustSyncOffset, resetSyncOffset } = useLyricsStore.getState();
  const [align, setAlign] = usePreference(SETTINGS.LYRICS_TEXT_ALIGN);
  const background = useLyricsBackground();
  const [, setBackground] = usePreference(SETTINGS.LYRICS_BACKGROUND);
  const [animation, setAnimation] = useLyricsAnimation();
  const [glow, setGlow] = useLyricsGlow();
  const [showTranslation, setShowTranslation] = useBoolPref(SETTINGS.LYRICS_SHOW_TRANSLATION);
  const [showRomanization, setShowRomanization] = useBoolPref(SETTINGS.LYRICS_SHOW_ROMANIZATION);
  const [romanizationOnly, setRomanizationOnly] = useBoolPref(SETTINGS.LYRICS_ROMANIZATION_ONLY);
  const [autoRomanize, setAutoRomanize] = useBoolPref(SETTINGS.LYRICS_AUTO_ROMANIZE);
  const [blurOtherLines, setBlurOtherLines] = useBoolPref(SETTINGS.LYRICS_BLUR_OTHER_LINES);
  const [keepScreenOn, setKeepScreenOn] = useBoolPref(SETTINGS.LYRICS_KEEP_SCREEN_ON);
  const { copy, save } = useLyricsActions(track);

  // A dialog can only open once the sheet over it is gone.
  const next = useRef<(() => void) | null>(null);
  const closeThen = (action: () => void) => () => {
    next.current = action;
    closeNativeGlassSheet();
  };

  // A library file's own lyrics are all it gets, so there is nothing to look up.
  const canLookUp = !isLocalMediaId(track.videoId ?? track.id);
  const tiles: GlassButton[] = [];
  if (canLookUp) {
    tiles.push({ id: "source", label: getString("lyrics_tile_source"), symbol: "text.magnifyingglass", onPress: closeThen(openSources) });
  }
  if (hasLyrics) {
    tiles.push(
      { id: "edit", label: getString("lyrics_tile_edit"), symbol: "pencil", onPress: closeThen(() => onEdit(currentLyricsText())) },
      { id: "copy", label: getString("lyrics_tile_copy"), symbol: "doc.on.doc", onPress: closeThen(() => void copy()) },
      { id: "save", label: getString("save"), symbol: "arrow.down.to.line", onPress: closeThen(() => void save()) },
      { id: "share", label: getString("lyrics_tile_share"), symbol: "square.and.arrow.up", onPress: closeThen(onShare) },
    );
  } else if (canLookUp) {
    tiles.push({ id: "edit", label: getString("lyrics_tile_write"), symbol: "pencil", onPress: closeThen(() => onEdit("")) });
  }

  const look: GlassSheetRow[] = [
    {
      id: "align",
      type: "segmented",
      label: getString("lyrics_alignment"),
      value: isAlign(align) ? align : "center",
      options: [
        { value: "left", label: getString("lyrics_align_left"), symbol: "text.alignleft" },
        { value: "center", label: getString("lyrics_align_center"), symbol: "text.aligncenter" },
        { value: "right", label: getString("lyrics_align_right"), symbol: "text.alignright" },
      ],
      onChange: setAlign,
    },
    { id: "background", type: "picker", label: getString("lyrics_background"), value: background, options: lyricsBackgroundOptions(), onChange: setBackground },
    {
      id: "animation",
      type: "picker",
      label: getString("lyrics_animation"),
      value: animation,
      options: lyricsAnimationOptions().map(({ value, label, description }) => ({ value, label, detail: description })),
      onChange: setAnimation,
    },
    { id: "glow", type: "picker", label: getString("lyrics_glow"), value: glow, options: lyricsGlowOptions(), onChange: setGlow },
  ];
  const language: GlassSheetRow[] = [
    { id: "translation", type: "switch", label: getString("lyrics_show_translation"), on: showTranslation, onChange: setShowTranslation },
    { id: "romanization", type: "switch", label: getString("lyrics_show_romanization"), on: showRomanization, onChange: setShowRomanization },
  ];
  if (showRomanization) {
    language.push(
      { id: "romanization-only", type: "switch", nested: true, label: getString("lyrics_romanization_only"), on: romanizationOnly, onChange: setRomanizationOnly },
      { id: "auto-romanize", type: "switch", nested: true, label: getString("lyrics_auto_romanize"), on: autoRomanize, onChange: setAutoRomanize },
    );
  }
  const screen: GlassSheetRow[] = [
    { id: "blur", type: "switch", label: getString("lyrics_blur_other_lines"), on: blurOtherLines, onChange: setBlurOtherLines },
  ];
  if (canKeepScreenOn()) {
    screen.push({ id: "keep-screen-on", type: "switch", label: getString("lyrics_keep_screen_on"), on: keepScreenOn, onChange: setKeepScreenOn });
  }

  useNativeGlassSheet(
    {
      title: getString("music_lyrics"),
      subtitle: providerName ? lyricsSourceLabel(providerName) : null,
      closeLabel: getString("close"),
      dark,
      height: SHEET_HEIGHT,
      leading: canLookUp
        ? { id: "refresh", label: getString("music_refresh_lyrics"), symbol: "arrow.clockwise", onPress: refresh }
        : undefined,
      tiles,
      groups: [
        look,
        language,
        screen,
        [
          {
            id: "sync",
            type: "stepper",
            label: getString("lyrics_sync"),
            valueLabel: getString("lyrics_sync_offset_value", seconds(syncOffsetMs)),
            lessLabel: getString("lyrics_sync_step", seconds(-SYNC_STEP_MS)),
            moreLabel: getString("lyrics_sync_step", seconds(SYNC_STEP_MS)),
            resetLabel: getString("lyrics_sync_reset"),
            onChange: (step) => (step === 0 ? resetSyncOffset() : adjustSyncOffset(step * SYNC_STEP_MS)),
          },
        ],
      ],
    },
    () => {
      onClose();
      next.current?.();
      next.current = null;
    },
  );
  return <SheetBackdrop />;
}
