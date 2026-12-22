import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("./nativeGlass", () => ({ isNativeGlassEnabled: () => true }));

const fresh = async () => {
  vi.resetModules();
  return { codecs: await import("./nativeCodecs"), health: await import("./codecHealth") };
};

describe("codecs on iOS", () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  it("answers with what the device decodes, asked once", async () => {
    invoke.mockResolvedValue({ h264: true, vp9: true, av1: false });
    const { codecs, health } = await fresh();
    await codecs.loadNativeCodecs();
    await codecs.loadNativeCodecs();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("native_supported_video_codecs");
    expect((["h264", "vp9", "av1"] as const).map((family) => health.deviceSupportsCodec(family))).toEqual([true, true, false]);
  });

  it("counts on H.264 alone when the device doesn't answer", async () => {
    invoke.mockRejectedValue(new Error("unknown command"));
    const { codecs, health } = await fresh();
    await codecs.loadNativeCodecs();
    expect((["h264", "vp9", "av1"] as const).map((family) => health.deviceSupportsCodec(family))).toEqual([true, false, false]);
  });
});
