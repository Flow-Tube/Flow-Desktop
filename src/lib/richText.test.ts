import { describe, expect, it } from "vitest";
import { expandTruncatedLinks, linkifyPlain, markFound, richSegments, sameWording, sliceRich } from "./richText";
import type { RichText as RichTextValue } from "../types/video";

describe("linkifyPlain", () => {
  it("links web addresses, timestamps and hashtags", () => {
    const rich = linkifyPlain("Intro 0:00, chorus 1:02:03 #Pop see https://example.com/a?b=1.");
    expect(rich.spans.map((span) => span.target)).toEqual([
      { kind: "timestamp", seconds: 0 },
      { kind: "timestamp", seconds: 3723 },
      { kind: "hashtag", tag: "#Pop" },
      { kind: "url", url: "https://example.com/a?b=1" },
    ]);
  });

  it("keeps a timestamp inside a link part of the link", () => {
    const rich = linkifyPlain("https://youtu.be/x?t=1:30");
    expect(rich.spans).toHaveLength(1);
    expect(rich.spans[0]?.target.kind).toBe("url");
  });

  it("does not take numbers or anchors for hashtags", () => {
    expect(linkifyPlain("issue #123 and a#b").spans).toEqual([]);
  });
});

describe("richSegments", () => {
  it("cuts text around links and custom emoji, by UTF-16 offset", () => {
    const segments = richSegments({
      text: "😭 see 1:05 :yt:",
      spans: [{ start: 7, length: 4, target: { kind: "timestamp", seconds: 65 } }],
      emojis: [{ start: 12, length: 4, imageUrl: "https://e/yt.png", label: "yt" }],
    });
    expect(segments.map((segment) => segment.text)).toEqual(["😭 see ", "1:05", " ", ":yt:"]);
    expect(segments[1]?.target).toEqual({ kind: "timestamp", seconds: 65 });
    expect(segments[3]?.emoji?.label).toBe("yt");
  });

  it("drops a run that overlaps an earlier one", () => {
    const segments = richSegments({
      text: "abcdef",
      spans: [
        { start: 0, length: 4, target: { kind: "url", url: "https://a" } },
        { start: 2, length: 3, target: { kind: "url", url: "https://b" } },
      ],
      emojis: [],
    });
    expect(segments.map((segment) => segment.text)).toEqual(["abcd", "ef"]);
  });
});

describe("richSegments with styles", () => {
  it("cuts text and links where a style starts or ends", () => {
    const segments = richSegments({
      text: "so bold and a link here",
      spans: [{ start: 14, length: 4, target: { kind: "url", url: "https://a.b" } }],
      emojis: [],
      styles: [
        { start: 3, length: 4, bold: true, italic: false, strikethrough: false },
        { start: 16, length: 7, bold: false, italic: true, strikethrough: false },
      ],
    });
    expect(segments.map((s) => [s.text, s.target?.kind ?? null, s.style ?? null])).toEqual([
      ["so ", null, null],
      ["bold", null, { bold: true, italic: false, strikethrough: false }],
      [" and a ", null, null],
      ["li", "url", null],
      ["nk", "url", { bold: false, italic: true, strikethrough: false }],
      [" here", null, { bold: false, italic: true, strikethrough: false }],
    ]);
  });
});

describe("inserted icons and highlights", () => {
  it("puts an icon inserted at a link's start before the link, both on the link's chip", () => {
    const rich = {
      text: "Find me @rick now",
      spans: [{ start: 8, length: 5, target: { kind: "channel" as const, channelId: "UC1" } }],
      emojis: [{ start: 8, length: 0, imageUrl: "https://e/a.png", label: "" }],
      highlights: [{ start: 8, length: 5 }],
    };
    const segments = richSegments(rich);
    expect(segments.map((segment) => [segment.text, Boolean(segment.emoji), Boolean(segment.target), segment.highlight])).toEqual([
      ["Find me ", false, false, undefined],
      ["", true, false, 0],
      ["@rick", false, true, 0],
      [" now", false, false, undefined],
    ]);
  });

  it("splits a link around an icon inserted inside it, keeping the link on both halves", () => {
    const rich = {
      text: "Twitch: \u00a0/ linus\u00a0",
      spans: [{ start: 8, length: 9, target: { kind: "url" as const, url: "https://twitch.tv/linus" } }],
      emojis: [{ start: 9, length: 0, imageUrl: "https://e/t.png", label: "" }],
      highlights: [{ start: 8, length: 9 }],
    };
    expect(richSegments(rich).map((segment) => [segment.text, Boolean(segment.emoji), segment.target?.kind, segment.highlight])).toEqual([
      ["Twitch: ", false, undefined, undefined],
      ["\u00a0", false, "url", 0],
      ["", true, undefined, 0],
      ["/ linus\u00a0", false, "url", 0],
    ]);
  });

  it("slices runs with the text", () => {
    const rich = { text: "ab #tag cd", spans: [{ start: 3, length: 4, target: { kind: "hashtag" as const, tag: "#tag" } }], emojis: [] };
    expect(sliceRich(rich, 3, 10).spans).toEqual([{ start: 0, length: 4, target: { kind: "hashtag", tag: "#tag" } }]);
  });
});

describe("markFound", () => {
  const rich = (text: string, spans: RichTextValue["spans"] = []): RichTextValue => ({ text, spans, emojis: [] });
  const marked = (value: RichTextValue, ranges: { start: number; end: number }[]) =>
    markFound(richSegments(value), ranges).map((piece) => [piece.text, Boolean(piece.found), Boolean(piece.target)]);

  it("marks the found stretch and cuts the text around it", () => {
    expect(marked(rich("the name is Jinwoo"), [{ start: 12, end: 18 }])).toEqual([
      ["the name is ", false, false],
      ["Jinwoo", true, false],
    ]);
  });

  it("keeps a link working across a find that starts inside it", () => {
    const value = rich("watch 1:23 now", [{ start: 6, length: 4, target: { kind: "timestamp", seconds: 83 } }]);
    expect(marked(value, [{ start: 8, end: 14 }])).toEqual([
      ["watch ", false, false],
      ["1:", false, true],
      ["23", true, true],
      [" now", true, false],
    ]);
  });

  it("leaves the pieces alone without finds", () => {
    const value = rich("plain");
    expect(markFound(richSegments(value), [])).toEqual(richSegments(value));
  });
});

describe("sameWording", () => {
  const NBSP = "\u00a0";
  /** `text` with a video link span over each piece of `linked`, found by its first occurrence. */
  const formatted = (text: string, linked: string[]): RichTextValue => ({
    text,
    spans: linked.map((piece) => ({
      start: text.indexOf(piece),
      length: piece.length,
      target: { kind: "url", url: "https://example.com" },
    })),
    emojis: [],
  });

  it("matches when YouTube only rewrote the links into chips", () => {
    const video = `${NBSP}${NBSP}${NBSP}•${NBSP}Water+Wool=Heat${NBSP}by${NBSP}TrustinTimber${NBSP}${NBSP}`;
    const profile = `${NBSP}${NBSP}/${NBSP}mylifeoutdoors${NBSP}${NBSP}`;
    const rich = formatted(`Watch this:${video}\nFacebook:${profile}`, [video, profile]);
    const plain = "Watch this: https://youtu.be/wMdgLNn1S4U?si=abc\nFacebook: https://www.facebook.com/MyLifeOutdoors/";
    expect(sameWording(rich, plain)).toBe(true);
  });

  it("matches a handle chip against the plain @handle", () => {
    const chip = `${NBSP}${NBSP}/${NBSP}@silencecamp${NBSP}${NBSP}`;
    expect(sameWording(formatted(`Youtube:${chip}`, [chip]), "Youtube: @silencecamp")).toBe(true);
  });

  it("matches timestamps and hashtags linked on one side and plain on the other", () => {
    const text = "0:00 Intro, 1:20 the build #diy";
    expect(sameWording(formatted(text, ["0:00", "1:20", "#diy"]), text)).toBe(true);
  });

  it("tells a translated description from the original", () => {
    const chip = `${NBSP}/${NBSP}example`;
    expect(sameWording(formatted(`Hola mundo${chip}`, [chip]), "Hello world https://example.com/example")).toBe(false);
  });

  it("matches a link the plain pattern misses, such as one with a capital Http", () => {
    const chip = `${NBSP}theengineeringmindset.com`;
    expect(sameWording(formatted(`WEBSITE:${chip} Links`, [chip]), "WEBSITE: Http://TheEngineeringMindset.com Links")).toBe(true);
  });

  it("matches a description with no links", () => {
    expect(sameWording(formatted("Just words.", []), "Just words.")).toBe(true);
  });
});

describe("expandTruncatedLinks", () => {
  it("restores a link YouTube shortened with an ellipsis and moves the runs after it", () => {
    const short = "https://calendly.com/marcosander/coac...";
    const full = "https://calendly.com/marcosander/coaching-session";
    const text = `Book ${short} and see https://example.com later`;
    const start = text.indexOf(short);
    const second = text.indexOf("https://example.com");
    const rich: RichTextValue = {
      text,
      spans: [
        { start, length: short.length, target: { kind: "url", url: full } },
        { start: second, length: "https://example.com".length, target: { kind: "url", url: "https://example.com" } },
      ],
      emojis: [{ start: second, length: 0, imageUrl: "https://e/site.png", label: "" }],
      styles: [{ start: 0, length: text.length, bold: true, italic: false, strikethrough: false }],
      highlights: [{ start, length: short.length }],
    };

    const expanded = expandTruncatedLinks(rich);
    const secondStart = 5 + full.length + " and see ".length;

    expect(expanded.text).toBe(`Book ${full} and see https://example.com later`);
    expect(expanded.spans).toEqual([
      { start: 5, length: full.length, target: { kind: "url", url: full } },
      { start: secondStart, length: "https://example.com".length, target: { kind: "url", url: "https://example.com" } },
    ]);
    expect(expanded.emojis).toEqual([{ start: secondStart, length: 0, imageUrl: "https://e/site.png", label: "" }]);
    expect(expanded.styles).toEqual([{ start: 0, length: expanded.text.length, bold: true, italic: false, strikethrough: false }]);
    expect(expanded.highlights).toEqual([{ start: 5, length: full.length }]);
  });

  it("restores a link shortened with a single ellipsis character", () => {
    const short = "https://example.com/a…";
    const full = "https://example.com/articles/1";
    const expanded = expandTruncatedLinks({
      text: `Read ${short}`,
      spans: [{ start: 5, length: short.length, target: { kind: "url", url: full } }],
      emojis: [],
    });
    expect(expanded.text).toBe(`Read ${full}`);
    expect(expanded.spans).toEqual([{ start: 5, length: full.length, target: { kind: "url", url: full } }]);
  });

  it("leaves ordinary links, non-link ellipses, and mismatched targets alone", () => {
    const text = "A title... https://example.com https://youtu.be/abc... https://other.test/x...";
    const rich: RichTextValue = {
      text,
      spans: [
        { start: text.indexOf("title..."), length: "title...".length, target: { kind: "channel", channelId: "UC1" } },
        { start: text.indexOf("https://example.com"), length: "https://example.com".length, target: { kind: "url", url: "https://example.com" } },
        { start: text.indexOf("https://youtu.be/abc..."), length: "https://youtu.be/abc...".length, target: { kind: "url", url: "https://vimeo.com/123" } },
        { start: text.indexOf("https://other.test/x..."), length: "https://other.test/x...".length, target: { kind: "url", url: "https://other.test/xyz" } },
      ],
      emojis: [],
    };
    expect(expandTruncatedLinks(rich)).toBe(rich);
  });
});
