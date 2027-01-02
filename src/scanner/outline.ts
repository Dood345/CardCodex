/**
 * The four edges of a card near where it is expected, as a hand-held camera sees them: smaller or larger than
 * the guide, turned a little, and narrower at the far end. `layFlat` then gives the card as if it lay square
 * under the camera, so that whatever is printed on it sits where it should.
 *
 * Pure: pixels in, geometry and pixels out.
 */
import type { RgbaImage } from './grid';
import type { Box } from './types';

export interface Point {
  x: number;
  y: number;
}
/** Corners in reading order: top left, top right, bottom right, bottom left. */
export type Quad = readonly [Point, Point, Point, Point];

/** How much around the guide is searched, as a share of its size, and the width of the copy searched in. */
export const OUTLINE_PAD = 0.14;
export const OUTLINE_WIDTH = 300;

/** The card is between these shares of the guide's size. */
const SIZE_MIN = 0.72;
const SIZE_MAX = 1.16;
/** Steepest side, as drift per pixel along it. */
const MAX_SLOPE = 0.13;
const SLOPES = 27;
/** Change of brightness (grey levels over two pixels) that counts as a full edge. */
const EDGE_FULL = 36;
/** Lines kept for each side. */
const KEEP = 9;
/** A card of all sizes has its printed frame this far inside its edge, as a share of its width. */
const BORDER = 0.048;
/** A printed frame lies between these shares of the card's width inside its edge. */
const FRAME_MIN = 0.022;
const FRAME_MAX = 0.075;
/** What a line loses for another one just outside it, in shares of that one. */
const BEYOND_COST = 0.7;
/** What an edge that is only inferred from the frame inside it counts, in shares of that one, and for how many lines one is inferred. */
const UNSEEN = 0.5;
const UNSEEN_FOR = 5;
/** What a border of one plain colour adds. */
const PLAIN = 1.4;
/** Score under which no card is seen and the caller keeps its guide. */
const MIN_SCORE = 1.3;

interface Line {
  /** Position at the middle of the side, and drift per pixel along it. */
  at: number;
  slope: number;
  score: number;
  /** The strongest line just outside this one, where the card's edge would be if this were only its printed frame. */
  beyond: number;
}

/**
 * Where the card's corners in `img` could be, likeliest first: up to `limit` answers that differ by more than
 * a border's width, none when no edges show. `guide` is where the card is expected (px of `img`), `aspect` a
 * card's width over its height.
 */
export function findOutlines(img: RgbaImage, guide: Box, aspect: number, limit = 1): { quad: Quad; score: number }[] {
  const { width: W, height: H } = img;
  const luma = new Float32Array(W * H);
  for (let i = 0; i < luma.length; i++) luma[i] = 0.299 * img.data[i * 4] + 0.587 * img.data[i * 4 + 1] + 0.114 * img.data[i * 4 + 2];
  const across = new Float32Array(W * H);
  const down = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      across[i] = Math.min(1, Math.abs(luma[i + 1] - luma[i - 1]) / EDGE_FULL);
      down[i] = Math.min(1, Math.abs(luma[i + W] - luma[i - W]) / EDGE_FULL);
    }
  }
  const cx = guide.x + guide.w / 2;
  const cy = guide.y + guide.h / 2;

  /** Strongest lines crossing the middle of a side between `lo` and `hi`; `half` is how far each way the side is followed. */
  const lines = (upright: boolean, lo: number, hi: number, half: number, out: -1 | 1): Line[] => {
    const mid = upright ? cy : cx;
    const max = upright ? W : H;
    const long = upright ? H : W;
    const edge = upright ? across : down;
    const all: Line[] = [];
    const from = Math.max(1, Math.ceil(lo - (out < 0 ? guide.w * 0.07 : 0)));
    const to = Math.min(max - 2, hi + (out > 0 ? guide.w * 0.07 : 0));
    for (let at = from; at <= to; at++) {
      let best: Line = { at, slope: 0, score: -1, beyond: 0 };
      for (let s = 0; s < SLOPES; s++) {
        const slope = -MAX_SLOPE + (2 * MAX_SLOPE * s) / (SLOPES - 1);
        let sum = 0;
        let n = 0;
        for (let t = -half; t <= half; t += 2) {
          const a = Math.round(mid + t);
          const b = Math.round(at + slope * t);
          if (a < 1 || a > long - 2) continue;
          n++;
          if (b >= 1 && b <= max - 2) sum += upright ? edge[a * W + b] : edge[b * W + a];
        }
        const score = n ? sum / n : 0;
        if (score > best.score) best = { at, slope, score, beyond: 0 };
      }
      all.push(best);
    }
    for (const l of all) {
      for (const o of all) {
        const d = (o.at - l.at) * out;
        if (d > guide.w * FRAME_MIN && d < guide.w * FRAME_MAX && Math.abs(o.slope - l.slope) < 0.045) l.beyond = Math.max(l.beyond, o.score);
      }
    }
    all.sort((a, b) => b.score - BEYOND_COST * b.beyond - (a.score - BEYOND_COST * a.beyond));
    const kept: Line[] = [];
    for (const l of all) {
      if (kept.length >= KEEP) break;
      if (kept.every((k) => Math.abs(k.at - l.at) > 2)) kept.push(l);
    }
    // A black border on a dark table has no edge to see, but its printed frame has: the card ends a border's width further out.
    for (const l of kept.slice(0, UNSEEN_FOR)) {
      const at = l.at + out * BORDER * guide.w * 0.9;
      if (at > 0 && at < max - 1 && kept.every((k) => Math.abs(k.at - at) > 2)) kept.push({ at, slope: l.slope, score: UNSEEN * l.score, beyond: 0 });
    }
    return kept;
  };
  const reachX = guide.w * SIZE_MIN * 0.36;
  const reachY = guide.h * SIZE_MIN * 0.4;
  const left = lines(true, guide.x - guide.w * OUTLINE_PAD, guide.x + guide.w * 0.24, reachY, -1);
  const right = lines(true, guide.x + guide.w * 0.76, guide.x + guide.w * (1 + OUTLINE_PAD), reachY, 1);
  const top = lines(false, guide.y - guide.h * OUTLINE_PAD, guide.y + guide.h * 0.24, reachX, -1);
  const bottom = lines(false, guide.y + guide.h * 0.76, guide.y + guide.h * (1 + OUTLINE_PAD), reachX, 1);

  const cross = (u: Line, l: Line): Point => {
    // x = u.at + u.slope (y - cy); y = l.at + l.slope (x - cx)
    const x = (u.at + u.slope * (l.at - l.slope * cx - cy)) / (1 - u.slope * l.slope);
    return { x, y: l.at + l.slope * (x - cx) };
  };
  const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  /** Brightness along a side, `inset` px inside it: the middle value, and how far the rest stray. */
  const band = (a: Point, b: Point, nx: number, ny: number, inset: number) => {
    const v: number[] = [];
    for (let i = 2; i <= 14; i++) {
      const t = i / 16;
      const x = Math.round(a.x + (b.x - a.x) * t + nx * inset);
      const y = Math.round(a.y + (b.y - a.y) * t + ny * inset);
      if (x >= 0 && y >= 0 && x < W && y < H) v.push(luma[y * W + x]);
    }
    if (v.length < 6) return { mid: 128, spread: 60 };
    v.sort((p, q) => p - q);
    return { mid: v[v.length >> 1], spread: v[Math.floor(v.length * 0.85)] - v[Math.floor(v.length * 0.15)] };
  };
  const found: { quad: Quad; score: number }[] = [];
  /** Keeps `next` among the answers, in the place of a worse one that says the same. */
  const keep = (next: { quad: Quad; score: number }) => {
    const same = found.findIndex((f) => f.quad.every((p, i) => dist(p, next.quad[i]) < guide.w * 0.03));
    if (same >= 0) {
      if (found[same].score >= next.score) return;
      found.splice(same, 1);
    }
    found.push(next);
    found.sort((a, b) => b.score - a.score);
    found.length = Math.min(found.length, limit);
  };
  for (const l of left) {
    for (const r of right) {
      const width = r.at - l.at;
      if (width < guide.w * SIZE_MIN || width > guide.w * SIZE_MAX) continue;
      for (const t of top) {
        for (const b of bottom) {
          const height = b.at - t.at;
          const shape = width / height / aspect;
          // A card leaning away from the camera looks shorter, never longer than it is by much.
          if (shape < 0.93 || shape > 1.13) continue;
          // Turned, all four sides turn together: the sides' mean drift is the opposite of the ends'.
          const turn = (l.slope + r.slope) / 2 + (t.slope + b.slope) / 2;
          if (Math.abs(turn) > 0.05) continue;
          const edges = [l, r, t, b].reduce((n, e) => n + e.score - BEYOND_COST * e.beyond, 0);
          const size = Math.min(1, width / guide.w);
          let score = edges * (0.55 + 0.45 * size) - Math.abs(Math.log(shape)) * 3 - Math.abs(turn) * 6;
          if (found.length === limit && score + PLAIN <= found[limit - 1].score) continue;
          const q: Quad = [cross(l, t), cross(r, t), cross(r, b), cross(l, b)];
          const inset = width * BORDER * 0.45;
          const sides = [
            band(q[0], q[3], 1, 0, inset),
            band(q[1], q[2], -1, 0, inset),
            band(q[0], q[1], 0, 1, inset),
          ];
          // The border is one plain colour all round; the bottom one may hold print, so only its tone counts.
          const mids = [...sides.map((s) => s.mid), band(q[3], q[2], 0, -1, inset).mid];
          const uneven = Math.max(...mids) - Math.min(...mids);
          const busy = (sides[0].spread + sides[1].spread + sides[2].spread) / 3;
          score += PLAIN * Math.max(0, 1 - uneven / 70) * Math.max(0, 1 - busy / 50);
          if (score >= MIN_SCORE && (found.length < limit || score > found[limit - 1].score)) keep({ quad: q, score });
        }
      }
    }
  }
  return found;
}

/** The map from the unit square to `q` (a projective map, as a camera makes it). */
export function quadMap(q: Quad): (u: number, v: number) => Point {
  const [a, b, c, d] = q;
  const sx = a.x - b.x + c.x - d.x;
  const sy = a.y - b.y + c.y - d.y;
  const dx1 = b.x - c.x;
  const dx2 = d.x - c.x;
  const dy1 = b.y - c.y;
  const dy2 = d.y - c.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return (u, v) => {
    const w = g * u + h * v + 1;
    return {
      x: ((b.x - a.x + g * b.x) * u + (d.x - a.x + h * d.x) * v + a.x) / w,
      y: ((b.y - a.y + g * b.y) * u + (d.y - a.y + h * d.y) * v + a.y) / w,
    };
  };
}

/**
 * A part of the card `quad` of `img` as it looks laid square: `part` in shares of the card, `width` px wide.
 * Pixels outside `img` come out grey.
 */
export function layFlat(img: RgbaImage, quad: Quad, part: Box, width: number, aspect: number): RgbaImage {
  const W = Math.max(1, Math.round(width));
  const H = Math.max(1, Math.round((W * part.h) / (part.w * aspect)));
  const data = new Uint8ClampedArray(W * H * 4);
  const at = quadMap(quad);
  const src = img.data;
  const sw = img.width;
  // Made smaller, a pixel is the mean of several places; made larger, one is enough.
  const a = at(part.x, part.y + part.h / 2);
  const b = at(part.x + part.w, part.y + part.h / 2);
  const n = Math.max(1, Math.min(4, Math.round(Math.hypot(a.x - b.x, a.y - b.y) / W)));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const p = at(part.x + (part.w * (x + (i + 0.5) / n)) / W, part.y + (part.h * (y + (j + 0.5) / n)) / H);
          const fx = p.x - 0.5;
          const fy = p.y - 0.5;
          const x0 = Math.floor(fx);
          const y0 = Math.floor(fy);
          if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= img.height - 1) {
            red += 128;
            green += 128;
            blue += 128;
            continue;
          }
          const ax = fx - x0;
          const ay = fy - y0;
          const o = (y0 * sw + x0) * 4;
          const u = o + sw * 4;
          const w00 = (1 - ax) * (1 - ay);
          const w10 = ax * (1 - ay);
          const w01 = (1 - ax) * ay;
          const w11 = ax * ay;
          red += src[o] * w00 + src[o + 4] * w10 + src[u] * w01 + src[u + 4] * w11;
          green += src[o + 1] * w00 + src[o + 5] * w10 + src[u + 1] * w01 + src[u + 5] * w11;
          blue += src[o + 2] * w00 + src[o + 6] * w10 + src[u + 2] * w01 + src[u + 6] * w11;
        }
      }
      const o = (y * W + x) * 4;
      data[o] = red / (n * n);
      data[o + 1] = green / (n * n);
      data[o + 2] = blue / (n * n);
      data[o + 3] = 255;
    }
  }
  return { width: W, height: H, data };
}
