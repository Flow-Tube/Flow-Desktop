import { useMemo, useRef } from "react";

import { CROSSFADE_LENGTHS } from "../../../../lib/audio/crossfade";
import { crossfadeLengthLabel } from "../../../../lib/audio/crossfadeLabels";
import { curvePoints, fittingRange } from "../../../../lib/audio/eq/graphPoints";
import { EqLimits } from "../../../../lib/audio/eq/models";
import { withBassBoost } from "../../../../lib/audio/eq/stateOps";
import { pickEqPreset, restoreCustomEq, useEqualizer, useMusicEqAvailable } from "../../../../lib/audio/eq/useEqualizer";
import { getString } from "../../../../lib/i18n/index";
import { closeNativeGlassSheet, useNativeGlassSheet, type GlassSheetRow } from "../../../../lib/nativePlayerGlass";
import { SETTINGS } from "../../../../lib/settings/schema";
import { useBoolPref, useNumberPref } from "../../../../lib/usePreference";
import { useEqStore } from "../../../../store/useEqStore";
import { formatDb } from "../../eq/eqFormat";
import { SheetBackdrop } from "./SheetBackdrop";

const SHEET_HEIGHT = 440;
const CURVE_POINTS = 72;
/** The dB range from the graph's middle to its edge; a taller curve widens it. */
const RANGE_DB = 15;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const speedLabel = (rate: number) => getString("music_speed_value", Number(rate.toFixed(2)));

/** The quick audio settings as a sheet: the equalizer's curve, presets and bass, then the rest. */
export function EqualizerSheet({ dark, onClose }: { dark: boolean; onClose: () => void }) {
  const eq = useEqualizer();
  const available = useMusicEqAvailable();
  const update = useEqStore((s) => s.update);
  const setEditorOpen = useEqStore((s) => s.setEditorOpen);
  const [normalization, setNormalization] = useBoolPref(SETTINGS.MUSIC_LOUDNESS_NORMALIZATION);
  const [speed, setSpeed] = useNumberPref(SETTINGS.MUSIC_PLAYBACK_SPEED);
  const [crossfade, setCrossfade] = useBoolPref(SETTINGS.MUSIC_CROSSFADE_ENABLED);
  const [crossfadeSeconds, setCrossfadeSeconds] = useNumberPref(SETTINGS.MUSIC_CROSSFADE_SECONDS);
  // The editor can only open once the sheet over it is gone.
  const editNext = useRef(false);

  const curve = useMemo(() => {
    const range = fittingRange(eq.drawnBands, RANGE_DB);
    return curvePoints(eq.drawnBands, CURVE_POINTS).map(({ level }) => {
      const height = Math.min(1, Math.max(0, (level + range) / (2 * range)));
      return Number(height.toFixed(4));
    });
  }, [eq.drawnBands]);

  const selectedId = eq.active.presetId;
  const chips = eq.presets.map((preset) => ({
    id: `preset-${preset.id}`,
    label: preset.name,
    selected: preset.id === selectedId,
    onPress: () => pickEqPreset(preset.id),
  }));
  if (eq.hasCustom) {
    chips.unshift({
      id: "preset-custom",
      label: getString("eq_preset_custom"),
      selected: selectedId === null,
      onPress: () => restoreCustomEq(eq.state.mode),
    });
  }

  const sound: GlassSheetRow[] = [
    {
      id: "eq-enabled",
      type: "switch",
      label: getString("music_equalizer"),
      on: eq.state.enabled,
      disabled: !available,
      onChange: (enabled) => update((s) => ({ ...s, enabled })),
    },
    {
      id: "bass",
      type: "slider",
      label: getString("eq_bass_boost"),
      min: 0,
      max: EqLimits.MAX_BASS_BOOST,
      step: 0.5,
      value: eq.state.bassBoost,
      valueLabel: formatDb(eq.state.bassBoost),
      disabled: !available,
      onChange: (db) => update((s) => withBassBoost(s, db)),
    },
  ];
  if (!available) sound.unshift({ id: "eq-unavailable", type: "note", label: getString("eq_unavailable_desc") });

  const speeds = SPEEDS.includes(speed) ? SPEEDS : [...SPEEDS, speed].sort((a, b) => a - b);
  const playback: GlassSheetRow[] = [
    { id: "normalization", type: "switch", label: getString("music_loudness_normalization"), on: normalization, onChange: setNormalization },
    {
      id: "speed",
      type: "picker",
      label: getString("music_playback_speed"),
      value: String(speed),
      options: speeds.map((rate) => ({ value: String(rate), label: speedLabel(rate) })),
      onChange: (rate) => setSpeed(Number(rate)),
    },
    { id: "crossfade", type: "switch", label: getString("music_crossfade"), on: crossfade, onChange: setCrossfade },
  ];
  if (crossfade) {
    playback.push({
      id: "crossfade-length",
      type: "picker",
      nested: true,
      label: getString("settings_music_crossfade_length"),
      value: String(crossfadeSeconds),
      options: CROSSFADE_LENGTHS.map((length) => ({ value: String(length), label: crossfadeLengthLabel(length) })),
      onChange: (length) => setCrossfadeSeconds(Number(length)),
    });
  }

  useNativeGlassSheet(
    {
      title: getString("music_equalizer"),
      subtitle: eq.state.enabled ? (eq.activeName ?? getString("eq_preset_custom")) : getString("eq_state_off"),
      closeLabel: getString("close"),
      dark,
      height: SHEET_HEIGHT,
      leading: {
        id: "eq-edit",
        label: getString("eq_edit"),
        symbol: "slider.vertical.3",
        onPress: () => {
          editNext.current = true;
          closeNativeGlassSheet();
        },
      },
      curve,
      chips,
      groups: [sound, playback],
    },
    () => {
      onClose();
      if (editNext.current) setEditorOpen(true);
    },
  );
  return <SheetBackdrop />;
}
