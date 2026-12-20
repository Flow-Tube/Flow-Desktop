// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThumbnailOption } from "./api/downloads";

const api = vi.hoisted(() => ({
  getThumbnailOptions: vi.fn(),
  saveThumbnail: vi.fn(),
  revealSavedThumbnail: vi.fn(() => Promise.resolve()),
}));
vi.mock("./api/downloads", () => api);

const { useThumbnailDownload } = await import("./useThumbnailDownload");
const { useAppSettingsStore } = await import("../store/useAppSettingsStore");
const { useUiStore } = await import("../store/useUiStore");
const { SETTINGS } = await import("./settings/schema");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const option = (size: ThumbnailOption["size"], format: ThumbnailOption["format"], width: number, height: number, bytes: number): ThumbnailOption => ({
  size,
  format,
  width,
  height,
  bytes,
});
const options = [
  option("maxres", "jpg", 1280, 720, 65_324),
  option("maxres", "webp", 1280, 720, 28_620),
  option("high", "jpg", 480, 360, 21_011),
  option("default", "jpg", 120, 90, 2_888),
];

let thumbnail: ReturnType<typeof useThumbnailDownload>;
let root: Root;
function Probe({ active }: { active: boolean }) {
  thumbnail = useThumbnailDownload("dQw4w9WgXcQ", active);
  return null;
}
const render = (active: boolean) => act(async () => root.render(createElement(Probe, { active })));

beforeEach(() => {
  api.getThumbnailOptions.mockReset().mockResolvedValue(options);
  api.saveThumbnail.mockReset().mockResolvedValue({ token: "t1", fileName: "Song.jpg" });
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  useAppSettingsStore.setState((s) => {
    const values = { ...s.values };
    delete values[SETTINGS.THUMBNAIL_DOWNLOAD_LOCATION];
    return { values };
  });
});

describe("useThumbnailDownload", () => {
  it("asks for the sizes only once the Thumbnail mode opens", async () => {
    await render(false);
    expect(api.getThumbnailOptions).not.toHaveBeenCalled();
    await render(true);
    expect(api.getThumbnailOptions).toHaveBeenCalledWith("dQw4w9WgXcQ");
    expect(thumbnail.formats).toEqual(["jpg", "webp"]);
    expect(thumbnail.rows.map((row) => row.size)).toEqual(["maxres", "high", "default"]);
    expect(thumbnail.selected?.size).toBe("maxres");
  });

  it("keeps the picked size when the format changes, and falls back to the largest when it has none", async () => {
    await render(true);
    await act(async () => thumbnail.setFormat("webp"));
    expect(thumbnail.selected).toEqual(options[1]);

    await act(async () => thumbnail.setFormat("jpg"));
    expect(thumbnail.selected).toEqual(options[0]);
    await act(async () => thumbnail.setSelectedKey("high.jpg"));
    await act(async () => thumbnail.setFormat("webp"));
    expect(thumbnail.selected).toEqual(options[1]);
  });

  it("saves the picked image under the given name in the thumbnail folder, then offers Show in folder", async () => {
    useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.THUMBNAIL_DOWNLOAD_LOCATION]: "/pics" } }));
    await render(true);
    await act(async () => thumbnail.setSelectedKey("high.jpg"));
    let saved = false;
    await act(async () => {
      saved = await thumbnail.save("My video");
    });
    expect(saved).toBe(true);
    expect(api.saveThumbnail).toHaveBeenCalledWith({
      videoId: "dQw4w9WgXcQ",
      size: "high",
      format: "jpg",
      directory: "/pics",
      fileName: "My video",
    });
    const toast = useUiStore.getState().toast;
    expect(toast?.actions.map((action) => action.label)).toEqual(["Show in folder"]);
    toast?.actions[0]?.onSelect?.();
    expect(api.revealSavedThumbnail).toHaveBeenCalledWith("t1");
  });

  it("says why a save failed and keeps the dialog open", async () => {
    api.saveThumbnail.mockRejectedValue({ message: "Thumbnail server returned 404", kind: "network" });
    await render(true);
    let saved = true;
    await act(async () => {
      saved = await thumbnail.save("My video");
    });
    expect(saved).toBe(false);
    expect(thumbnail.error).toBeTruthy();
  });

  it("shows a failed list with a retry that asks again", async () => {
    api.getThumbnailOptions.mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(true);
    expect(thumbnail.failed).toBe(true);
    await act(async () => thumbnail.retry());
    expect(api.getThumbnailOptions).toHaveBeenCalledTimes(2);
    expect(thumbnail.failed).toBe(false);
    expect(thumbnail.rows).toHaveLength(3);
  });
});
