import { describe, expect, it } from "vitest";

import type { RecapSummary } from "../api/recap";
import { drawPoster, POSTER_HEIGHT, POSTER_WIDTH, posterData } from "./recapPoster";

const item = (name: string) => ({ id: name, name, count: 1, durationMs: 0, detail: "", imageUrl: "", kind: "OTHER" as const });

const summary = {
  video: { views: 12, topChannels: [item("A channel")] },
  music: { plays: 7, topArtists: [item("An artist")] },
  combined: { totalMs: 3_900_000, activeDays: 5, longestStreak: 3 },
  insights: ["NIGHT_OWL"],
} as unknown as RecapSummary;

/** A canvas context that notes what was written and how far things reach. */
function fakeContext() {
  const texts: { text: string; x: number; y: number; font: string }[] = [];
  const noop = () => {};
  const ctx = {
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText(this: { font: string }, text: string, x: number, y: number) {
      texts.push({ text, x, y, font: this.font });
    },
    fillRect: noop,
    beginPath: noop,
    closePath: noop,
    arc: noop,
    fill: noop,
    clip: noop,
    save: noop,
    restore: noop,
    roundRect: noop,
    drawImage: noop,
    createPattern: () => null,
    font: "",
    letterSpacing: "0px",
    globalAlpha: 1,
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

const palette = { ground: "a", ink: "b", tile: "c", tileInk: "d", figureFont: "condensed", labelFont: "mono", tracked: true };

describe("posterData", () => {
  it("takes its figures, names and first insight from the summary", () => {
    const data = posterData(summary, "September 2026");
    expect(data.totalTime).toBe("1 h 5 min");
    expect(data.tiles).toHaveLength(4);
    expect(data.tiles[0]![0]).toBe("12");
    expect(data.tiles[3]![0]).toBe("3 days");
    expect(data.channelName).toBe("A channel");
    expect(data.artistName).toBe("An artist");
    expect(data.insight).toBe("Night owl");
  });
});

describe("drawPoster", () => {
  it("writes every figure inside the poster, without overlapping the portraits", () => {
    const { ctx, texts } = fakeContext();
    drawPoster(ctx, posterData(summary, "September 2026"), { channel: null, artist: null, grain: null }, palette);
    const written = texts.map((entry) => entry.text);
    for (const text of ["FLOW RECAP", "SEPTEMBER 2026", "1 H 5 MIN", "12", "3 DAYS", "A CHANNEL", "AN ARTIST", "NIGHT OWL", "MADE WITH FLOW"]) {
      expect(written).toContain(text);
    }
    for (const entry of texts) {
      expect(entry.y).toBeGreaterThan(0);
      expect(entry.y).toBeLessThanOrEqual(POSTER_HEIGHT);
      expect(entry.x).toBeLessThanOrEqual(POSTER_WIDTH);
    }
    const time = texts.find((entry) => entry.text === "1 H 5 MIN")!;
    expect(time.y).toBeGreaterThan(72 + 190 + 372);
  });

  it("sets figures in the story's condensed face and labels in its mono face", () => {
    const { ctx, texts } = fakeContext();
    drawPoster(ctx, posterData(summary, "September 2026"), { channel: null, artist: null, grain: null }, palette);
    const fontOf = (text: string) => texts.find((entry) => entry.text === text)!.font;
    expect(fontOf("1 H 5 MIN")).toContain("condensed");
    expect(fontOf("A CHANNEL")).toContain("condensed");
    expect(fontOf("TOP CHANNEL")).toContain("mono");
    expect(fontOf("MADE WITH FLOW")).toContain("mono");
  });

  it("keeps labels as written where letters join", () => {
    const { ctx, texts } = fakeContext();
    drawPoster(ctx, posterData(summary, "September 2026"), { channel: null, artist: null, grain: null }, { ...palette, tracked: false });
    expect(texts.map((entry) => entry.text)).toContain("Made with Flow");
  });

  it("still draws with no channel, artist or insight", () => {
    const { ctx, texts } = fakeContext();
    const data = { ...posterData(summary, "2026"), channelName: null, artistName: null, insight: null };
    drawPoster(ctx, data, { channel: null, artist: null, grain: null }, palette);
    expect(texts.map((entry) => entry.text)).toContain("MADE WITH FLOW");
  });
});
