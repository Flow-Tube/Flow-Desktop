// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { useSettledDecoding } from "./useSettledDecoding";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Settled = ReturnType<typeof useSettledDecoding>;

function mount(src: string | null) {
  let latest!: Settled;
  const Reader = (props: { src: string | null }) => {
    latest = useSettledDecoding(props.src);
    return null;
  };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Reader, { src })));
  return { get: () => latest, rerender: (next: string | null) => act(() => root.render(createElement(Reader, { src: next }))) };
}

function image(src: string, decode?: () => Promise<void>) {
  const img = document.createElement("img");
  img.setAttribute("src", src);
  Object.defineProperty(img, "decode", { value: decode, configurable: true });
  return img;
}

describe("useSettledDecoding", () => {
  it("stays async until the first decode has finished, then is sync", async () => {
    const hook = mount("a.webp");
    expect(hook.get().decoding).toBe("async");
    let finish!: () => void;
    act(() => hook.get().settle(image("a.webp", () => new Promise<void>((resolve) => { finish = resolve; }))));
    expect(hook.get().decoding).toBe("async");
    await act(async () => { finish(); await Promise.resolve(); });
    expect(hook.get().decoding).toBe("sync");
  });

  it("settles even when the decode is refused, so the picture is never left async", async () => {
    const hook = mount("a.webp");
    await act(async () => { hook.get().settle(image("a.webp", () => Promise.reject(new Error("no")))); await Promise.resolve(); await Promise.resolve(); });
    expect(hook.get().decoding).toBe("sync");
  });

  it("settles at once where the web view has no decode()", () => {
    const hook = mount("a.webp");
    act(() => hook.get().settle(image("a.webp", undefined)));
    expect(hook.get().decoding).toBe("sync");
  });

  it("starts over when the picture changes, such as a fallback file", async () => {
    const hook = mount("a.webp");
    const decode = vi.fn(() => Promise.resolve());
    await act(async () => { hook.get().settle(image("a.webp", decode)); await Promise.resolve(); });
    expect(hook.get().decoding).toBe("sync");
    hook.rerender("b.jpg");
    expect(hook.get().decoding).toBe("async");
    hook.rerender(null);
    expect(hook.get().decoding).toBe("async");
  });
});
