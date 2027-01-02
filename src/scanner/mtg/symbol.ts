/**
 * Magic set symbols read from a picture of the card.
 *
 * Once the name is read, only the sets that printed that card are in question, so the symbol at the right
 * end of the type line is not recognised among all 340: it is compared with the few drawings those sets
 * use (public/data/mtg/set-icons, as Scryfall draws them) and the best fit wins.
 *
 * A symbol is printed solid black, or since 1998 in black, silver, gold or orange, often inside a thin
 * outline, on a frame of any colour. So no colour is assumed: for a drawing laid over a spot of the
 * picture, the brightness there is explained by three flat tones, one inside the drawing, one in a thin
 * ring around it and one outside, whatever those tones are. The score is how much of the spot's variation
 * that explains (the multiple correlation R, 0..1). Silver, gold and bronze are shaded from light to dark,
 * which flat tones explain badly, so the drawing's outline is compared with the edges in the picture as
 * well, and the two count half each. Every spot of the region and a range of sizes is tried.
 *
 * Pure: the caller samples the region and rasterises the drawings.
 */
import { atOnce } from '../breathe';
import type { RgbaImage } from '../grid';
import type { Box } from '../types';

/** A drawing as coverage, 0..1 per pixel, cropped to its ink; `RASTER` px on the longer side. */
export interface SymbolRaster {
  width: number;
  height: number;
  data: Float32Array;
}

/** Longer side of a rasterised drawing, px. */
export const SYMBOL_RASTER = 96;
/** Pixels per card width the region is sampled at: a symbol is then some 18 to 40 px wide. */
export const SYMBOL_CARD_PX = 380;
/**
 * A symbol is printed to fill a small box at the end of the type line, as a share of the card's width: a tall
 * one is as high as the box, a wide one as wide. Sizes tried are this fit, times SYMBOL_SCALES.
 */
const SYMBOL_BOX = { w: 0.1, h: 0.055 };
export const SYMBOL_SCALES: readonly number[] = [0.78, 0.88, 1, 1.12, 1.25];
/** Blank margin kept around the drawing in the comparison, and the ring's width, as shares of its longer side. */
const MARGIN = 0.14;
const RING = 0.07;

export interface SymbolHit {
  icon: string;
  /** Multiple correlation of the best placement, 0..1. */
  score: number;
  /** Where the drawing sat, in sample px. */
  box: Box;
}

interface Template {
  w: number;
  h: number;
  /** Drawing and ring, each with its mean taken off. */
  ink: Float32Array;
  ring: Float32Array;
  inkVar: number;
  ringVar: number;
  cov: number;
  /** Where the drawing's outline runs, its mean taken off. */
  edge: Float32Array;
  edgeVar: number;
}

/** Coverage raster from RGBA pixels (alpha is the ink), cropped to the ink. Undefined for an empty picture. */
export function symbolRaster(img: RgbaImage): SymbolRaster | undefined {
  const { width: W, height: H, data } = img;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 40) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0) return undefined;
  const width = x1 - x0 + 1;
  const height = y1 - y0 + 1;
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[y * width + x] = data[((y + y0) * W + x + x0) * 4 + 3] / 255;
  return { width, height, data: out };
}

/** The drawing at `size` px on its longer side, with margin and ring, ready to compare. */
function template(r: SymbolRaster, size: number): Template {
  const k = size / Math.max(r.width, r.height);
  const pad = Math.max(2, Math.round(size * MARGIN));
  const iw = Math.max(3, Math.round(r.width * k));
  const ih = Math.max(3, Math.round(r.height * k));
  const w = iw + 2 * pad;
  const h = ih + 2 * pad;
  const ink = new Float32Array(w * h);
  // Area average of the raster under each pixel.
  for (let y = 0; y < ih; y++) {
    const sy0 = Math.floor((y * r.height) / ih);
    const sy1 = Math.max(sy0 + 1, Math.ceil(((y + 1) * r.height) / ih));
    for (let x = 0; x < iw; x++) {
      const sx0 = Math.floor((x * r.width) / iw);
      const sx1 = Math.max(sx0 + 1, Math.ceil(((x + 1) * r.width) / iw));
      let sum = 0;
      let n = 0;
      for (let sy = sy0; sy < sy1 && sy < r.height; sy++) for (let sx = sx0; sx < sx1 && sx < r.width; sx++, n++) sum += r.data[sy * r.width + sx];
      ink[(y + pad) * w + x + pad] = n ? sum / n : 0;
    }
  }
  const reach = Math.max(1, Math.round(size * RING));
  const ring = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let dy = -reach; dy <= reach; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -reach; dx <= reach; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w || dx * dx + dy * dy > reach * reach + 0.5) continue;
          const v = ink[yy * w + xx];
          if (v > m) m = v;
        }
      }
      ring[y * w + x] = m - ink[y * w + x];
    }
  }
  const edge = edges(ink, w, h);
  const n = w * h;
  const centre = (a: Float32Array) => {
    let mean = 0;
    for (let i = 0; i < n; i++) mean += a[i];
    mean /= n;
    let v = 0;
    for (let i = 0; i < n; i++) {
      a[i] -= mean;
      v += a[i] * a[i];
    }
    return v;
  };
  const inkVar = centre(ink);
  const ringVar = centre(ring);
  const edgeVar = centre(edge);
  let cov = 0;
  for (let i = 0; i < n; i++) cov += ink[i] * ring[i];
  return { w, h, ink, ring, inkVar, ringVar, cov, edge, edgeVar };
}

/** How steeply the values change at each pixel (Sobel, its length), softened by one pixel so that a near miss still counts. */
function edges(a: Float32Array, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = a[i - w + 1] + 2 * a[i + 1] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - 1] - a[i + w - 1];
      const gy = a[i + w - 1] + 2 * a[i + w] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - w] - a[i - w + 1];
      g[i] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      out[i] = (4 * g[i] + 2 * (g[i - 1] + g[i + 1] + g[i - w] + g[i + w]) + g[i - w - 1] + g[i - w + 1] + g[i + w - 1] + g[i + w + 1]) / 16;
    }
  }
  return out;
}

/** Running sums that give any window's mean and variance. */
function runningSums(a: Float32Array, W: number, H: number): { sum: Float64Array; sq: Float64Array } {
  const sum = new Float64Array((W + 1) * (H + 1));
  const sq = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let rs = 0;
    let rq = 0;
    for (let x = 0; x < W; x++) {
      const v = a[y * W + x];
      rs += v;
      rq += v * v;
      sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + rs;
      sq[(y + 1) * (W + 1) + x + 1] = sq[y * (W + 1) + x + 1] + rq;
    }
  }
  return { sum, sq };
}

/** A spot must vary at least this much (standard deviation, of 255) to hold a symbol at all: flat paper correlates with anything. */
const MIN_CONTRAST = 9;

/**
 * Each of `symbols` laid over the region at every place and size: its best placement, best symbol first.
 * `cardPx` is the card's width in the region's pixels.
 */
export function matchSymbols(img: RgbaImage, symbols: ReadonlyMap<string, SymbolRaster>, cardPx: number): SymbolHit[] {
  return atOnce(matchingSymbols(img, symbols, cardPx));
}

/** More drawings than this are first laid on at one size, and only the best of them at every size. */
const ROUGH_OVER = 30;
const ROUGH_KEEP = 20;

/** `matchSymbols`, drawing by drawing: a basic land has 190 of them, seconds of work on a phone. */
export function* matchingSymbols(img: RgbaImage, symbols: ReadonlyMap<string, SymbolRaster>, cardPx: number): Generator<void, SymbolHit[]> {
  const W = img.width;
  const H = img.height;
  const luma = new Float32Array(W * H);
  for (let i = 0; i < luma.length; i++) luma[i] = 0.299 * img.data[i * 4] + 0.587 * img.data[i * 4 + 1] + 0.114 * img.data[i * 4 + 2];
  const steep = edges(luma, W, H);
  const { sum, sq } = runningSums(luma, W, H);
  const es = runningSums(steep, W, H);
  const S = W + 1;
  const scoreAt = (t: Template, x0: number, y0: number): number => {
    const n = t.w * t.h;
    const at = (a: Float64Array) => a[(y0 + t.h) * S + x0 + t.w] - a[y0 * S + x0 + t.w] - a[(y0 + t.h) * S + x0] + a[y0 * S + x0];
    const s = at(sum);
    const variance = at(sq) - (s * s) / n;
    if (variance < n * MIN_CONTRAST * MIN_CONTRAST) return 0;
    let a = 0;
    let b = 0;
    let e = 0;
    for (let y = 0; y < t.h; y++) {
      const row = (y0 + y) * W + x0;
      const tr = y * t.w;
      for (let x = 0; x < t.w; x++) {
        const v = luma[row + x];
        a += v * t.ink[tr + x];
        b += v * t.ring[tr + x];
        e += steep[row + x] * t.edge[tr + x];
      }
    }
    // Least squares on two regressors: the share of the variance they explain together.
    const det = t.inkVar * t.ringVar - t.cov * t.cov;
    if (det <= 0) return 0;
    const explained = (a * a * t.ringVar - 2 * a * b * t.cov + b * b * t.inkVar) / det;
    const tone = Math.sqrt(Math.max(0, Math.min(1, explained / variance)));
    const esum = at(es.sum);
    const evar = at(es.sq) - (esum * esum) / n;
    const outline = evar > 0 && t.edgeVar > 0 ? Math.max(0, e / Math.sqrt(evar * t.edgeVar)) : 0;
    return 0.5 * tone + 0.5 * outline;
  };
  const lay = (icon: string, raster: SymbolRaster, scales: readonly number[]): SymbolHit => {
    let best: SymbolHit = { icon, score: 0, box: { x: 0, y: 0, w: 0, h: 0 } };
    const fitted = Math.min(SYMBOL_BOX.w / raster.width, SYMBOL_BOX.h / raster.height) * Math.max(raster.width, raster.height);
    for (const scale of scales) {
      const t = template(raster, fitted * scale * cardPx);
      if (t.w > W || t.h > H) continue;
      let bx = 0;
      let by = 0;
      let bs = -1;
      for (let y = 0; y + t.h <= H; y += 2) {
        for (let x = 0; x + t.w <= W; x += 2) {
          const s = scoreAt(t, x, y);
          if (s > bs) [bs, bx, by] = [s, x, y];
        }
      }
      for (let y = Math.max(0, by - 1); y <= Math.min(H - t.h, by + 1); y++) {
        for (let x = Math.max(0, bx - 1); x <= Math.min(W - t.w, bx + 1); x++) {
          const s = scoreAt(t, x, y);
          if (s > bs) [bs, bx, by] = [s, x, y];
        }
      }
      if (bs > best.score) best = { icon, score: bs, box: { x: bx, y: by, w: t.w, h: t.h } };
    }
    return best;
  };
  const order = (p: SymbolHit, q: SymbolHit) => q.score - p.score || p.icon.localeCompare(q.icon);
  let hits: SymbolHit[] = [];
  const rough = symbols.size > ROUGH_OVER;
  for (const [icon, raster] of symbols) {
    hits.push(lay(icon, raster, rough ? [1] : SYMBOL_SCALES));
    yield;
  }
  if (rough) {
    const close = hits.sort(order).slice(0, ROUGH_KEEP);
    hits = hits.slice(ROUGH_KEEP);
    for (const h of close) {
      hits.push(lay(h.icon, symbols.get(h.icon)!, SYMBOL_SCALES));
      yield;
    }
  }
  return hits.sort(order);
}
