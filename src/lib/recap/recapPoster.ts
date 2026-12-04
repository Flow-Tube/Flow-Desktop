import type { CSSProperties } from "react";

import type { RecapSummary } from "../api/recap";
import { APP_LOCALE, getPlural, getString } from "../i18n/index";
import { fitText } from "../canvasImage";
import { resolveCssColors } from "../color/resolveCssColor";
import { INSIGHT_LABELS, spentTimeLabel } from "./recapFormat";

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1920;
const PADDING = 72;
const TILE_GAP = 24;
const TILE_HEIGHT = 168;
const MAX_PORTRAIT = 520;
/** How much of a portrait the second one covers. */
const PORTRAIT_OVERLAP = 0.24;
const HEADER_BOTTOM = PADDING + 136;

export interface PosterData {
  periodLabel: string;
  totalTime: string;
  tiles: [value: string, label: string][];
  channelName: string | null;
  artistName: string | null;
  insight: string | null;
}

export function posterData(summary: RecapSummary, periodLabel: string): PosterData {
  const insight = summary.insights[0];
  return {
    periodLabel,
    totalTime: spentTimeLabel(summary.combined.totalMs),
    tiles: [
      [String(summary.video.views), getString("recap_views")],
      [String(summary.music.plays), getString("recap_plays")],
      [String(summary.combined.activeDays), getString("recap_active_days")],
      [getPlural("recap_days", summary.combined.longestStreak), getString("recap_streak")],
    ],
    channelName: summary.video.topChannels[0]?.name || null,
    artistName: summary.music.topArtists[0]?.name || null,
    insight: insight ? getString(INSIGHT_LABELS[insight][0]) : null,
  };
}

export interface PosterPalette {
  ground: string;
  ink: string;
  tile: string;
  tileInk: string;
  /** The story's condensed face, for the period, figures and names. */
  figureFont: string;
  /** The story's mono face, for labels. */
  labelFont: string;
  /** Tracked, upper-case labels; off where letters join, as in Arabic. */
  tracked: boolean;
}

/**
 * The last story page's colours turned around, accent ground and page-coloured ink, so the card reads
 * as an object on its page and as a poster alone. A canvas can't read CSS variables or `color-mix`,
 * so they are resolved through an element first.
 */
export function posterPalette(tint: CSSProperties): PosterPalette {
  const variables = Object.fromEntries(Object.entries(tint).map(([name, value]) => [name, String(value)]));
  const [ground, ink, tile, tileInk] = resolveCssColors(
    ["var(--story-accent)", "var(--story-ground)", "var(--story-raised)", "var(--story-ink)"],
    variables,
  );
  const root = getComputedStyle(document.documentElement);
  return {
    ground: ground!,
    ink: ink!,
    tile: tile!,
    tileInk: tileInk!,
    figureFont: root.getPropertyValue("--story-font-figure").trim() || "sans-serif",
    labelFont: root.getPropertyValue("--story-font-label").trim() || "monospace",
    tracked: document.documentElement.dir !== "rtl",
  };
}

/** Labels carry this much space between letters, as a share of their size. */
const LABEL_TRACKING = 0.14;
const MARK_SIZE = 30;
const MARK_INSET = 30;
const GRAIN_ALPHA = 0.08;
const MARK_ALPHA = 0.35;

/** Sets a face, with tracking where the canvas supports it. */
function setFont(ctx: CanvasRenderingContext2D, font: string, size: number, tracking = 0) {
  ctx.font = font.replace("{size}", `${size}px`);
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${tracking * size}px`;
}

function drawPortrait(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  name: string,
  x: number,
  y: number,
  size: number,
  fill: string,
  ink: string,
  font: string,
) {
  const radius = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + radius, y + radius, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.clip();
  if (image) {
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      x,
      y,
      size,
      size,
    );
  } else {
    ctx.fillStyle = ink;
    ctx.font = `700 ${Math.round(size * 0.42)}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name.slice(0, 1).toLocaleUpperCase(APP_LOCALE), x + radius, y + radius);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }
  ctx.restore();
}

/** A light grain over the ground, and a registration mark in each corner, as the story's frame has. */
function drawFinish(ctx: CanvasRenderingContext2D, grain: HTMLImageElement | null, ink: string) {
  const pattern = grain ? ctx.createPattern(grain, "repeat") : null;
  ctx.save();
  if (pattern) {
    ctx.globalAlpha = GRAIN_ALPHA;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  }
  ctx.globalAlpha = MARK_ALPHA;
  ctx.fillStyle = ink;
  const half = MARK_SIZE / 2;
  for (const x of [MARK_INSET, POSTER_WIDTH - MARK_INSET - MARK_SIZE]) {
    for (const y of [MARK_INSET, POSTER_HEIGHT - MARK_INSET - MARK_SIZE]) {
      ctx.fillRect(x + half - 1, y, 2, MARK_SIZE);
      ctx.fillRect(x, y + half - 1, MARK_SIZE, 2);
    }
  }
  ctx.restore();
}

export interface PosterImages {
  channel: HTMLImageElement | null;
  artist: HTMLImageElement | null;
  grain: HTMLImageElement | null;
}

const FIGURE_SIZE = 150;

/**
 * The card the story ends on and the image that gets saved, in today's layout: the period, its two
 * faces, its time in a headline figure, four tiles, the top channel and artist, the trait that stood
 * out and the Flow mark. Figures and names take the story's condensed face, labels its mono face.
 */
export function drawPoster(ctx: CanvasRenderingContext2D, data: PosterData, images: PosterImages, palette: PosterPalette) {
  const { ground, ink, tile, tileInk, figureFont, labelFont, tracked } = palette;
  const figure = `700 {size} ${figureFont}`;
  const label = `500 {size} ${labelFont}`;
  const caps = (text: string) => text.toLocaleUpperCase(APP_LOCALE);
  const labelText = (text: string) => (tracked ? caps(text) : text);
  const tracking = tracked ? LABEL_TRACKING : 0;
  const contentWidth = POSTER_WIDTH - PADDING * 2;
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  drawFinish(ctx, images.grain, ink);

  ctx.fillStyle = ink;
  ctx.textBaseline = "alphabetic";
  setFont(ctx, label, 30, tracking);
  ctx.fillText(labelText(getString("recap_title")), PADDING, PADDING + 36);
  setFont(ctx, figure, 104);
  ctx.fillText(fitText(ctx, caps(data.periodLabel), contentWidth), PADDING, HEADER_BOTTOM);

  let y = POSTER_HEIGHT - PADDING;
  setFont(ctx, label, 26, tracking);
  ctx.textAlign = "right";
  ctx.fillText(labelText(getString("recap_story_made_with")), POSTER_WIDTH - PADDING, y);
  ctx.textAlign = "left";
  if (data.insight) {
    setFont(ctx, figure, 54);
    ctx.fillText(fitText(ctx, caps(data.insight), contentWidth * 0.6), PADDING, y);
  }
  y -= 88;

  const named: [string, string | null][] = [
    [getString("recap_summary_top_artist"), data.artistName],
    [getString("recap_summary_top_channel"), data.channelName],
  ];
  for (const [name, value] of named) {
    if (!value) continue;
    setFont(ctx, figure, 58);
    ctx.fillText(fitText(ctx, caps(value), contentWidth), PADDING, y);
    setFont(ctx, label, 26, tracking);
    ctx.fillText(labelText(name), PADDING, y - 60);
    y -= 124;
  }

  const tileWidth = (contentWidth - TILE_GAP) / 2;
  const rows = 2;
  const tilesTop = y - rows * TILE_HEIGHT - TILE_GAP + 24;
  data.tiles.forEach(([value, name], index) => {
    const x = PADDING + (index % 2) * (tileWidth + TILE_GAP);
    const top = tilesTop + Math.floor(index / 2) * (TILE_HEIGHT + TILE_GAP);
    ctx.fillStyle = tile;
    ctx.beginPath();
    ctx.roundRect(x, top, tileWidth, TILE_HEIGHT, 36);
    ctx.fill();
    ctx.fillStyle = tileInk;
    setFont(ctx, figure, 76);
    ctx.fillText(fitText(ctx, caps(value), tileWidth - 72), x + 36, top + 88);
    setFont(ctx, label, 24, tracking);
    ctx.fillText(fitText(ctx, labelText(name), tileWidth - 72), x + 36, top + 134);
  });

  ctx.fillStyle = ink;
  setFont(ctx, label, 28, tracking);
  ctx.fillText(labelText(getString("recap_total_time")), PADDING, tilesTop - 32);
  setFont(ctx, figure, FIGURE_SIZE);
  const figureBaseline = tilesTop - 84;
  ctx.fillText(fitText(ctx, caps(data.totalTime), contentWidth), PADDING, figureBaseline);

  // The two faces fill what the words leave, so the card has no hole in the middle.
  const room = figureBaseline - FIGURE_SIZE * 0.78 - HEADER_BOTTOM - 2 * TILE_GAP;
  const faces = [data.channelName, data.artistName].filter(Boolean).length;
  const across = faces > 1 ? contentWidth / (2 - PORTRAIT_OVERLAP) : contentWidth;
  const size = Math.min(MAX_PORTRAIT, room, across);
  const portraitsY = HEADER_BOTTOM + TILE_GAP + (room - size) / 2;
  let portraitX = PADDING;
  if (data.channelName) {
    drawPortrait(ctx, images.channel, data.channelName, portraitX, portraitsY, size, tile, tileInk, figureFont);
    portraitX += size * (1 - PORTRAIT_OVERLAP);
  }
  if (data.artistName) drawPortrait(ctx, images.artist, data.artistName, portraitX, portraitsY, size, ink, ground, figureFont);
}

/** Draws the poster and encodes it. A portrait that can't be read back never loses the poster. */
export async function renderPosterBlob(data: PosterData, images: PosterImages, palette: PosterPalette): Promise<Blob | null> {
  const encode = (withImages: PosterImages) =>
    new Promise<Blob | null>((resolve) => {
      const canvas = document.createElement("canvas");
      canvas.width = POSTER_WIDTH;
      canvas.height = POSTER_HEIGHT;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      try {
        drawPoster(ctx, data, withImages, palette);
        canvas.toBlob(resolve, "image/png");
      } catch {
        resolve(null);
      }
    });
  return (await encode(images)) ?? (await encode({ channel: null, artist: null, grain: images.grain }));
}
