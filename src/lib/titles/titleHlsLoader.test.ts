import { describe, expect, it, vi } from "vitest";

const loaded = vi.hoisted(() => ({ calls: [] as Array<{ context: { url?: string }; callbacks: Record<string, (...a: unknown[]) => void> }> }));
vi.mock("hls.js", () => ({
  default: {
    DefaultConfig: {
      loader: class {
        load(context: { url?: string }, _config: unknown, callbacks: Record<string, (...a: unknown[]) => void>) {
          loaded.calls.push({ context, callbacks });
        }
      },
    },
  },
}));

import { titleHlsLoader } from "./titleHlsLoader";

describe("titleHlsLoader", () => {
  const proxied = "http://127.0.0.1:9/mext/abc?url=https%3A%2F%2Fcdn.example%2Fmaster.m3u8";
  const Loader = titleHlsLoader(proxied) as new (config: unknown) => { load: (c: object, config: unknown, cb: object) => void };

  it("fetches a key through the session and hands hls.js back its own context", () => {
    const context = { url: "https://keys.example/enc.key", frag: {}, keyInfo: {} };
    const seen: unknown[] = [];
    new Loader({}).load(context, {}, {
      onSuccess: (_response: unknown, _stats: unknown, ctx: unknown) => seen.push(ctx),
      onError: (_response: unknown, ctx: unknown) => seen.push(ctx),
    });
    const call = loaded.calls[loaded.calls.length - 1]!;
    expect(call.context.url).toBe(`http://127.0.0.1:9/mext/abc?url=${encodeURIComponent("https://keys.example/enc.key")}`);
    expect(context.url).toBe("https://keys.example/enc.key");
    call.callbacks.onSuccess!({ url: call.context.url, data: new ArrayBuffer(16) }, {}, call.context, null);
    call.callbacks.onError!({ code: 403, text: "" }, call.context, null, {});
    expect(seen).toEqual([context, context]);
  });

  it("reports answers from the upstream address", () => {
    let answered = "";
    new Loader({}).load({ url: proxied }, {}, { onSuccess: (response: { url: string }) => (answered = response.url) });
    const call = loaded.calls[loaded.calls.length - 1]!;
    call.callbacks.onSuccess!({ url: call.context.url }, {}, call.context, null);
    expect(answered).toBe("https://cdn.example/master.m3u8");
  });
});
