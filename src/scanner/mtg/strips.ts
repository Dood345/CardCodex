/**
 * The parts of a Magic card that hold text, cut out, evened out and stacked into one picture for the text
 * engine. Read whole, a card gives the engine its artwork too, and it finds letters there: a stray "one"
 * and "19" once passed for a set code and a number. Old frames also print pale lettering on marble, which
 * only reads once the brightness around each letter is taken off.
 *
 * Pure: regions come in as pixels, the sheet goes out as pixels, and the lines read from it are mapped
 * back to the frame.
 */
import type { RgbaImage } from '../grid';
import type { Box, RecognizedLine } from '../types';

export type StripId = 'title' | 'type' | 'text' | 'bottom';

export interface StripSpec {
  id: StripId;
  /** Share of the card: x, y, width, height. Generous, for a card that is not quite where the guide is. */
  at: Box;
  /** How its pixels are treated: as they are, evened out with the lettering made dark, or both, one above the other. */
  looks: readonly ('plain' | 'even')[];
}

/** Width of the sheet, px. Lettering ends up 25 to 60 px high for a card that fills the guide. */
export const SHEET_WIDTH = 1400;
const GUTTER = 28;

/** Where each kind of text sits, whatever the frame (1993, 1997, 2003, 2015). The bottom line is small and read in halves, twice as large. */
export const MTG_STRIPS: readonly StripSpec[] = [
  { id: 'title', at: { x: 0.01, y: 0.015, w: 0.98, h: 0.11 }, looks: ['plain', 'even'] },
  { id: 'type', at: { x: 0.02, y: 0.53, w: 0.86, h: 0.12 }, looks: ['plain', 'even'] },
  { id: 'text', at: { x: 0.04, y: 0.62, w: 0.92, h: 0.29 }, looks: ['even'] },
  { id: 'bottom', at: { x: 0.01, y: 0.885, w: 0.56, h: 0.1 }, looks: ['even'] },
  { id: 'bottom', at: { x: 0.43, y: 0.885, w: 0.56, h: 0.1 }, looks: ['even'] },
];

/** One strip's place on the sheet and the frame region it shows. */
export interface SheetPart {
  id: StripId;
  region: Box;
  y: number;
  h: number;
}

/** `at` (shares of `card`) in frame px, kept inside the frame. */
export function stripRegion(at: Box, card: Box, frame: { w: number; h: number }): Box {
  const x0 = Math.max(0, card.x + at.x * card.w);
  const y0 = Math.max(0, card.y + at.y * card.h);
  const x1 = Math.min(frame.w, card.x + (at.x + at.w) * card.w);
  const y1 = Math.min(frame.h, card.y + (at.y + at.h) * card.h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

function lumaOf(img: RgbaImage): Float32Array {
  const n = img.width * img.height;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.299 * img.data[i * 4] + 0.587 * img.data[i * 4 + 1] + 0.114 * img.data[i * 4 + 2];
  return out;
}

/**
 * Brightness with the slow changes taken out (mean and spread of the pixels around each one) and turned so
 * that the lettering is dark: letters cover less than the paper, so they are the longer tail.
 */
export function evenOut(luma: Float32Array, w: number, h: number, reach: number): Float32Array {
  const S = w + 1;
  const sum = new Float64Array(S * (h + 1));
  const sq = new Float64Array(S * (h + 1));
  for (let y = 0; y < h; y++) {
    let a = 0;
    let b = 0;
    for (let x = 0; x < w; x++) {
      const v = luma[y * w + x];
      a += v;
      b += v * v;
      sum[(y + 1) * S + x + 1] = sum[y * S + x + 1] + a;
      sq[(y + 1) * S + x + 1] = sq[y * S + x + 1] + b;
    }
  }
  const z = new Float32Array(w * h);
  let skew = 0;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - reach);
    const y1 = Math.min(h, y + reach + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - reach);
      const x1 = Math.min(w, x + reach + 1);
      const n = (x1 - x0) * (y1 - y0);
      const at = (t: Float64Array) => t[y1 * S + x1] - t[y0 * S + x1] - t[y1 * S + x0] + t[y0 * S + x0];
      const mean = at(sum) / n;
      const sd = Math.sqrt(Math.max(0, at(sq) / n - mean * mean));
      const v = (luma[y * w + x] - mean) / (sd + 10);
      z[y * w + x] = v;
      skew += v * v * v;
    }
  }
  const sign = skew > 0 ? -1 : 1;
  for (let i = 0; i < z.length; i++) z[i] = Math.max(0, Math.min(255, 185 + sign * z[i] * 62));
  return z;
}

/**
 * The sheet: every strip at the sheet's width, one under the other. `sample` returns a frame region as
 * pixels of the width asked for.
 */
export async function buildSheet(
  specs: readonly StripSpec[],
  card: Box,
  frame: { w: number; h: number },
  sample: (region: Box, width: number) => RgbaImage | Promise<RgbaImage>,
): Promise<{ img: RgbaImage; parts: SheetPart[] }> {
  const rows: { part: SheetPart; luma: Float32Array; w: number }[] = [];
  let y = GUTTER;
  for (const s of specs) {
    const region = stripRegion(s.at, card, frame);
    if (region.w < 20 || region.h < 6) continue;
    const img = await sample(region, SHEET_WIDTH);
    const luma = lumaOf(img);
    for (const look of s.looks) {
      const px = look === 'plain' ? luma : evenOut(luma, img.width, img.height, Math.round(img.width * 0.022));
      rows.push({ part: { id: s.id, region, y, h: img.height }, luma: px, w: img.width });
      y += img.height + GUTTER;
    }
  }
  const data = new Uint8ClampedArray(SHEET_WIDTH * y * 4).fill(255);
  for (const r of rows) {
    for (let j = 0; j < r.part.h; j++) {
      for (let i = 0; i < Math.min(r.w, SHEET_WIDTH); i++) {
        const o = ((r.part.y + j) * SHEET_WIDTH + i) * 4;
        data[o] = data[o + 1] = data[o + 2] = r.luma[j * r.w + i];
      }
    }
  }
  return { img: { width: SHEET_WIDTH, height: y, data }, parts: rows.map((r) => r.part) };
}

/** The sheet's lines by strip, their boxes back in frame px. A line between two strips belongs to neither. */
export function linesByStrip(lines: readonly RecognizedLine[], parts: readonly SheetPart[]): Record<StripId, RecognizedLine[]> {
  const out: Record<StripId, RecognizedLine[]> = { title: [], type: [], text: [], bottom: [] };
  for (const l of lines) {
    const cy = l.bbox.y + l.bbox.h / 2;
    const p = parts.find((q) => cy >= q.y && cy <= q.y + q.h);
    if (!p) continue;
    const k = p.region.w / SHEET_WIDTH;
    out[p.id].push({ ...l, bbox: { x: p.region.x + l.bbox.x * k, y: p.region.y + (l.bbox.y - p.y) * k, w: l.bbox.w * k, h: l.bbox.h * k } });
  }
  return out;
}
