import type { CSSProperties } from "react";

import type { RecapSummary } from "../api/recap";
import type { TitlesRecap } from "../api/titles";
import { APP_LOCALE, getPlural, getString } from "../i18n/index";
import { fitText } from "../canvasImage";
import { resolveCssColors } from "../color/resolveCssColor";
import { INSIGHT_LABELS, spentTimeLabel } from "./recapFormat";
import { coverRect } from "./softBackdrop";

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1920;
const PADDING = 72;
const TILE_GAP = 24;
const TILE_HEIGHT = 168;
const MAX_PORTRAIT = 520;
/** How much of a portrait the second one covers. */
const PORTRAIT_OVERLAP = 0.24;
/** Width over height of a movie or show poster. */
const POSTER_FACE_ASPECT = 2 / 3;
const POSTER_FACE_RADIUS = 28;
const HEADER_BOTTOM = PADDING + 136;

export interface PosterData {
  /** Whose card it is, above the period. */
  brand: string;
  periodLabel: string;
  totalTime: string;
  /** What the time figure counts. */
  timeLabel: string;
  tiles: [value: string, label: string][];
  /** The names the card lists, top first; the first two also have their faces drawn, in this order. */
  named: { label: string; name: string }[];
  insight: string | null;
  /** Round portraits for channels and artists, 2:3 posters for movies and shows. */
  faces: "round" | "poster";
}

export function posterData(summary: RecapSummary, periodLabel: string): PosterData {
  const insight = summary.insights[0];
  return {
    brand: getString("recap_title"),
    periodLabel,
    totalTime: spentTimeLabel(summary.combined.totalMs),
    timeLabel: getString("recap_total_time"),
    tiles: [
      [String(summary.video.views), getString("recap_views")],
      [String(summary.music.plays), getString("recap_plays")],
      [String(summary.combined.activeDays), getString("recap_active_days")],
      [getPlural("recap_days", summary.combined.longestStreak), getString("recap_streak")],
    ],
    named: [
      { label: getString("recap_summary_top_channel"), name: summary.video.topChannels[0]?.name ?? "" },
      { label: getString("recap_summary_top_artist"), name: summary.music.topArtists[0]?.name ?? "" },
    ].filter((row) => row.name),
    insight: insight ? getString(INSIGHT_LABELS[insight][0]) : null,
    faces: "round",
  };
}

/** The Movies & TV card: the two most watched titles as its faces, with the top genre. */
export function titlesPosterData(recap: TitlesRecap, periodLabel: string): PosterData {
  const [first, second] = recap.topTitles;
  return {
    brand: getString("recap_story_brand_cinema"),
    periodLabel,
    totalTime: spentTimeLabel(recap.activity.totalMs),
    // Watched anywhere, not only in Flow.
    timeLabel: getString("titles_recap_time"),
    tiles: [
      [String(recap.movies), getString("titles_recap_movies")],
      [String(recap.episodes), getString("titles_recap_episodes")],
      [String(recap.shows), getString("titles_recap_shows")],
      [String(recap.activity.activeDays), getString("recap_active_days")],
    ],
    named: [
      { label: getString("titles_recap_top_titles"), name: first?.name ?? "" },
      { label: getString("titles_story_second"), name: second?.name ?? "" },
    ].filter((row) => row.name),
    insight: recap.genres[0]?.name ?? null,
    faces: "poster",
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

/** A face on the card: a round portrait, or a poster with rounded corners. */
function drawFace(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  name: string,
  box: { x: number; y: number; width: number; height: number; round: boolean },
  fill: string,
  ink: string,
  font: string,
) {
  const { x, y, width, height, round } = box;
  ctx.save();
  ctx.beginPath();
  if (round) ctx.arc(x + width / 2, y + height / 2, width / 2, 0, Math.PI * 2);
  else ctx.roundRect(x, y, width, height, POSTER_FACE_RADIUS);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.clip();
  if (image) {
    const { sx, sy, sw, sh } = coverRect(image.naturalWidth, image.naturalHeight, width, height);
    ctx.drawImage(image, sx, sy, sw, sh, x, y, width, height);
  } else {
    ctx.fillStyle = ink;
    ctx.font = `700 ${Math.round(width * 0.42)}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name.slice(0, 1).toLocaleUpperCase(APP_LOCALE), x + width / 2, y + height / 2);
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
  /** The faces of `named`'s first two rows, in the same order. */
  faces: (HTMLImageElement | null)[];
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
  ctx.fillText(labelText(data.brand), PADDING, PADDING + 36);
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

  // Drawn upwards from the foot of the card, so the last name sits lowest.
  for (const { label: name, name: value } of [...data.named].reverse()) {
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
  ctx.fillText(labelText(data.timeLabel), PADDING, tilesTop - 32);
  setFont(ctx, figure, FIGURE_SIZE);
  const figureBaseline = tilesTop - 84;
  ctx.fillText(fitText(ctx, caps(data.totalTime), contentWidth), PADDING, figureBaseline);

  // The two faces fill what the words leave, so the card has no hole in the middle.
  const room = figureBaseline - FIGURE_SIZE * 0.78 - HEADER_BOTTOM - 2 * TILE_GAP;
  const faces = data.named.slice(0, 2);
  const round = data.faces === "round";
  const aspect = round ? 1 : POSTER_FACE_ASPECT;
  const across = faces.length > 1 ? contentWidth / (2 - PORTRAIT_OVERLAP) : contentWidth;
  const width = Math.min(MAX_PORTRAIT, room * aspect, across);
  const height = width / aspect;
  const top = HEADER_BOTTOM + TILE_GAP + (room - height) / 2;
  faces.forEach((face, index) => {
    const x = PADDING + index * width * (1 - PORTRAIT_OVERLAP);
    const [fill, faceInk] = index === 0 ? [tile, tileInk] : [ink, ground];
    drawFace(ctx, images.faces[index] ?? null, face.name, { x, y: top, width, height, round }, fill, faceInk, figureFont);
  });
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
  return (await encode(images)) ?? (await encode({ faces: [], grain: images.grain }));
}
