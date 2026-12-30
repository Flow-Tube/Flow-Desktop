// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DeArrowOverride } from "../../lib/api/foss";
import type { VideoSummary } from "../../types/video";

const dearrow = vi.hoisted(() => ({ state: { override: null as unknown, settled: true } }));
vi.mock("../../lib/useDeArrowOverride", () => ({ useDeArrowOverrideState: () => dearrow.state }));
vi.mock("../../lib/useOriginalTitle", () => ({ useOriginalTitle: () => null }));

const { useCardArt } = await import("./useCardArt");
const { useAppSettingsStore } = await import("../../store/useAppSettingsStore");
const { useSettingsStore } = await import("../../store/useSettingsStore");
const { SETTINGS } = await import("../../lib/settings/schema");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = "dQw4w9WgXcQ";
const SUBMITTED = "https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=dQw4w9WgXcQ&time=9";
const answer = (extra: Partial<DeArrowOverride>) =>
  ({ title: null, thumbnailUrl: null, hasThumbnailEntry: false, randomTime: 0.4, videoDuration: 200, ...extra }) as DeArrowOverride;

let root: Root;
let shown: string | null | undefined;
function Probe({ video }: { video: VideoSummary }) {
  shown = useCardArt(video, { thumbnailWidth: 300 }).thumbnail.src;
  return null;
}
const show = (extra: Partial<VideoSummary> = {}) => {
  act(() => root.render(createElement(Probe, { video: { id: ID, title: "t", channelName: "c", ...extra } as VideoSummary })));
  return shown?.replace(/^.*\/(?=[a-z0-9]+\.webp$)/, "");
};
const pick = (frame: string, dearrowOn = false) => {
  useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.VIDEO_THUMBNAIL_FRAME]: frame, [SETTINGS.DEARROW_RANDOM_FRAME]: "true" } }));
  useSettingsStore.setState({ dearrowEnabled: dearrowOn });
};

beforeEach(() => {
  vi.stubGlobal("devicePixelRatio", 1);
  dearrow.state = { override: null, settled: true };
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe("Video thumbnails", () => {
  it.each([["off", "mqdefault.webp"], ["start", "mq1.webp"], ["middle", "mq2.webp"], ["end", "mq3.webp"]])(
    "with %s, a card shows %s",
    (frame, file) => {
      pick(frame);
      expect(show()).toBe(file);
    },
  );

  it.each([{ isShort: true }, { isLive: true }, { isUpcoming: true }])("leaves the own image of %o", (kind) => {
    pick("start");
    expect(show(kind)).toBe("mqdefault.webp");
  });

  it("puts a submitted DeArrow thumbnail first, and the picked frame before DeArrow's random one", () => {
    pick("start", true);
    dearrow.state = { override: answer({ thumbnailUrl: SUBMITTED, hasThumbnailEntry: true }), settled: true };
    expect(show()).toBe(SUBMITTED);
    dearrow.state = { override: answer({}), settled: true };
    expect(show()).toBe("mq1.webp");
  });

  it("leaves DeArrow's random frame alone on the uploader's choice", () => {
    pick("off", true);
    dearrow.state = { override: answer({}), settled: true };
    expect(show()).toContain("time=80");
  });

  it("holds the box until DeArrow answers", () => {
    pick("end", true);
    dearrow.state = { override: null, settled: false };
    expect(show()).toBeFalsy();
  });
});
