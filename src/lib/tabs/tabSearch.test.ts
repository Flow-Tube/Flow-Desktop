import { describe, expect, it } from "vitest";
import { foldForSearch, searchTabs, type SearchableTab } from "./tabSearch";

const items: SearchableTab[] = [
  { id: "a", label: "Home" },
  { id: "b", label: "Rust ownership in 10 minutes", channel: "Let's Get Rusty", stack: "Tutorials" },
  { id: "c", label: "Café del Mar mix", channel: "Chillout", stack: "Music" },
  { id: "d", label: "Trusting the process", channel: "Talks" },
  { id: "e", label: "Bonobo live", channel: "Bonobo", stack: "Music" },
];

describe("foldForSearch", () => {
  it("ignores case and accents", () => {
    expect(foldForSearch("Café ÉCLAIR")).toBe("cafe eclair");
  });
});

describe("searchTabs", () => {
  it("lists every tab, in order, for an empty query", () => {
    expect(searchTabs("  ", items)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("finds names regardless of case and accents", () => {
    expect(searchTabs("cafe", items)).toEqual(["c"]);
    expect(searchTabs("CAFÉ", items)).toEqual(["c"]);
  });

  it("puts a word start before a match inside a word", () => {
    expect(searchTabs("rust", items)).toEqual(["b", "d"]);
  });

  it("also matches the channel and the stack, after names", () => {
    expect(searchTabs("music", items)).toEqual(["c", "e"]);
    expect(searchTabs("bonobo", items)).toEqual(["e"]);
    expect(searchTabs("tutorials", items)).toEqual(["b"]);
  });

  it("needs every word to match somewhere", () => {
    expect(searchTabs("rust minutes", items)).toEqual(["b"]);
    expect(searchTabs("rust bonobo", items)).toEqual([]);
  });
});
