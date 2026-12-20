// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamVariant } from "../../types/video";

vi.mock("../../lib/audio/eq/useEqualizer", () => ({ useEqActive: () => false }));
vi.mock("../../lib/audio/useVideoEqAvailable", () => ({ useVideoEqAvailable: () => false }));

const { PlayerSettingsMenu } = await import("./PlayerSettingsMenu");
const { useAppSettingsStore } = await import("../../store/useAppSettingsStore");
const { SETTINGS } = await import("../../lib/settings/schema");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const variant = (id: string, qualityLabel: string, width: number, height: number): StreamVariant => ({
  id,
  localUrl: "",
  qualityLabel,
  mimeType: 'video/mp4; codecs="avc1.640028"',
  width,
  height,
  isDefault: false,
  isPlayable: true,
  hasAudio: true,
  isVideoOnly: false,
  deliveryMethod: "dash",
});

const qualities = [
  variant("4320", "4320p", 7680, 4320),
  variant("2160", "2160p60 HDR", 3840, 2160),
  variant("1440", "1440p60", 2560, 1440),
  variant("1080", "1080p", 1920, 1080),
  variant("720", "720p60", 1280, 720),
];

let host: HTMLDivElement;
let root: Root;

function render() {
  act(() =>
    root.render(
      createElement(PlayerSettingsMenu, {
        open: true,
        pane: "quality",
        onPaneChange: () => {},
        onClose: () => {},
        qualities,
        selectedQualityId: "auto",
        isDashPlayback: true,
        captions: [],
        selectedCaptionId: "off",
        setSelectedCaptionId: () => {},
        audioTracks: [],
        setSelectedAudioTrackId: () => {},
        speedOptions: [1],
        speedSliderEnabled: false,
        playbackRate: 1,
        onSelectPlaybackRate: () => {},
      }),
    ),
  );
}

/** Each quality row's first line, as the menu prints it. */
const rows = () =>
  qualities.map((quality) => {
    const label = [...host.querySelectorAll("button span span")].find((span) =>
      span.textContent?.startsWith(quality.qualityLabel),
    );
    return label?.textContent ?? null;
  });

beforeEach(() => {
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  useAppSettingsStore.setState((s) => {
    const values = { ...s.values };
    delete values[SETTINGS.PLAYER_QUALITY_NAMES];
    return { values };
  });
});

describe("player quality menu names (#967)", () => {
  it("names 8K, 4K and HD by default, and nothing at 720p", () => {
    render();
    expect(rows()).toEqual(["4320p8K", "2160p60 HDR4K", "1440p60HD", "1080pHD", "720p60"]);
    expect(host.querySelectorAll("sup")).toHaveLength(4);
  });

  it("prints the plain labels when the switch is off", () => {
    useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.PLAYER_QUALITY_NAMES]: "false" } }));
    render();
    expect(rows()).toEqual(qualities.map((quality) => quality.qualityLabel));
    expect(host.querySelector("sup")).toBeNull();
  });
});
