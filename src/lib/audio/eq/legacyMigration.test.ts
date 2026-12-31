import { beforeEach, describe, expect, it, vi } from "vitest";
import { GraphicEq } from "./limits";

const storageState = vi.hoisted(() => ({ value: null as string | null }));

vi.mock("../../storage/profileStorage", () => ({
  profileStorage: {
    getItem: vi.fn(() => storageState.value),
  },
}));

const { LEGACY_MUSIC_CONFIG_KEY, migrateLegacyEq, readLegacyEqConfig } = await import("./legacyMigration");

describe("legacyMigration", () => {
  beforeEach(() => {
    storageState.value = null;
  });

  it("returns null for missing or untouched disabled configs", () => {
    expect(migrateLegacyEq(null)).toBeNull();
    expect(migrateLegacyEq({})).toBeNull();
    expect(migrateLegacyEq({ eqEnabled: false, eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })).toBeNull();
    expect(migrateLegacyEq({ eqEnabled: "true", eqGains: ["bad", null, undefined] })).toBeNull();
  });

  it("migrates enabled flat EQ and clamps, rounds, and sanitizes corrupt band gains", () => {
    const enabledFlat = migrateLegacyEq({ eqEnabled: true, eqGains: [] });
    expect(enabledFlat).not.toBeNull();
    expect(enabledFlat?.enabled).toBe(true);
    expect(enabledFlat?.mode).toBe("GRAPHIC");
    expect(enabledFlat?.graphic.presetId).toBeNull();
    expect(enabledFlat?.graphic.curve.bands).toHaveLength(GraphicEq.FREQUENCIES.length);
    expect(enabledFlat?.graphic.curve.bands.every((b) => b.gain === 0)).toBe(true);

    const custom = migrateLegacyEq({
      eqEnabled: false,
      eqGains: [999, -999, 2.34, "not-a-number", Number.POSITIVE_INFINITY, -1.26],
    });
    expect(custom).not.toBeNull();
    expect(custom?.enabled).toBe(false);
    expect(custom?.graphic.curve.bands[0]?.gain).toBe(GraphicEq.MAX_GAIN);
    expect(custom?.graphic.curve.bands[1]?.gain).toBe(-GraphicEq.MAX_GAIN);
    expect(custom?.graphic.curve.bands[2]?.gain).toBe(2.5);
    expect(custom?.graphic.curve.bands[3]?.gain).toBe(0);
    expect(custom?.graphic.curve.bands[4]?.gain).toBe(0);
    expect(custom?.graphic.curve.bands[5]?.gain).toBe(-1.5);
    expect(custom?.graphic.curve.bands[9]?.gain).toBe(0);
  });

  it("reads legacy EQ JSON safely from profileStorage and rejects corrupt or non-object payloads", () => {
    expect(LEGACY_MUSIC_CONFIG_KEY).toBe("flow_music_player");
    expect(readLegacyEqConfig()).toBeNull();

    storageState.value = "{not json";
    expect(readLegacyEqConfig()).toBeNull();

    storageState.value = JSON.stringify("string-payload");
    expect(readLegacyEqConfig()).toBeNull();

    storageState.value = JSON.stringify(null);
    expect(readLegacyEqConfig()).toBeNull();

    storageState.value = JSON.stringify({ eqEnabled: true, eqGains: [3, 0, -2] });
    expect(readLegacyEqConfig()).toEqual({ eqEnabled: true, eqGains: [3, 0, -2] });
  });
});
