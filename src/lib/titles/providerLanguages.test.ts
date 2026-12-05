import { describe, expect, it } from "vitest";

import type { ExtensionSummary } from "../api/mediaExt";
import { mergeOrder, providerLanguages, providersIn } from "./providerLanguages";

const p = (id: string, languages: string[]) => ({ id, languages }) as ExtensionSummary;
const list = [p("a", ["en"]), p("b", ["it", "EN"]), p("c", ["es"]), p("d", ["en", "es"])];

describe("provider languages", () => {
  it("counts each language once per provider, most listed first", () => {
    expect(providerLanguages(list)).toEqual([
      { code: "en", count: 3 },
      { code: "es", count: 2 },
      { code: "it", count: 1 },
    ]);
  });

  it("keeps the providers of one language, or all", () => {
    expect(providersIn(list, "en").map((x) => x.id)).toEqual(["a", "b", "d"]);
    expect(providersIn(list, "").length).toBe(4);
  });

  it("puts a reordered subset back into its own places", () => {
    expect(mergeOrder(["a", "b", "c", "d"], ["d", "a", "b"])).toEqual(["d", "a", "c", "b"]);
  });
});
