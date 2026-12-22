import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import { clearTranslationCache, readTranslationProvider, resolveTargetLanguage, translateText } from "./iosTranslate";

describe("iosTranslate", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    clearTranslationCache();
  });

  it("resolves target languages from explicit codes or the app language", () => {
    expect(resolveTargetLanguage("de", "en")).toBe("de");
    expect(resolveTargetLanguage("app", "fr-FR")).toBe("fr");
    expect(resolveTargetLanguage("app", "zh_CN")).toBe("zh-CN");
    expect(resolveTargetLanguage("pt-BR", "en")).toBe("pt-BR");
    expect(resolveTargetLanguage("en-US", "de")).toBe("en");
  });

  it("defaults unknown providers to off", () => {
    expect(readTranslationProvider("google")).toBe("google");
    expect(readTranslationProvider("lingva")).toBe("lingva");
    expect(readTranslationProvider("unknown")).toBe("off");
    expect(readTranslationProvider(undefined)).toBe("off");
  });

  it("caches backend translation responses by provider, language and text", async () => {
    invokeMock.mockResolvedValue({ translated: "Hallo Welt", detectedLang: "en", provider: "google" });
    const first = await translateText("Hello world", "de", "google");
    const second = await translateText("Hello world", "de", "google");
    expect(first.translated).toBe("Hallo Welt");
    expect(second).toEqual(first);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("translate_text", {
      text: "Hello world",
      targetLang: "de",
      provider: "google",
    });
  });
});
