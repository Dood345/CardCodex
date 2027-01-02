import { describe, expect, it } from 'vitest';
import type { RgbaImage } from './grid';
import { findOutlines, layFlat, quadMap, type Quad } from './outline';

const ASPECT = 63 / 88;

/** A bordered card with corners `quad` on a table of brightness `table`, `w` × `h` px. */
function scene(w: number, h: number, quad: Quad, table: (x: number, y: number) => number, border = 18): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = table(i % w, Math.floor(i / w));
    data.set([v, v, v, 255], i * 4);
  }
  const at = quadMap(quad);
  for (let j = 0; j < 1400; j++) {
    for (let i = 0; i < 1000; i++) {
      const u = (i + 0.5) / 1000;
      const v = (j + 0.5) / 1400;
      const p = at(u, v);
      const x = Math.floor(p.x);
      const y = Math.floor(p.y);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const inFrame = u > 0.05 && u < 0.95 && v > 0.04 && v < 0.95;
      const inArt = u > 0.1 && u < 0.9 && v > 0.11 && v < 0.55;
      const shade = inArt ? 90 + 50 * Math.sin(i / 60) * Math.cos(j / 45) : inFrame ? 185 : border;
      data.set([shade, shade, shade, 255], (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
}

const guide = { x: 34, y: 48, w: 232, h: 324 };
const off = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));

describe('the outline of a card held by hand', () => {
  // Smaller than the guide, turned, and narrower at the top: the Disenchant of the feedback.
  const leaning: Quad = [{ x: 62, y: 62 }, { x: 246, y: 55 }, { x: 250, y: 338 }, { x: 40, y: 328 }];

  it('is found on a light table', () => {
    const [best] = findOutlines(scene(300, 420, leaning, () => 170), guide, ASPECT);
    expect(off(best.quad, leaning)).toBeLessThan(7);
  });

  it('is found where a black border lies on something nearly black', () => {
    const [best] = findOutlines(scene(300, 420, leaning, (_, y) => (y > 250 ? 20 : 170)), guide, ASPECT);
    expect(off(best.quad, leaning)).toBeLessThan(12);
  });

  it('is nothing on an empty table', () => {
    const blank = { width: 300, height: 420, data: new Uint8ClampedArray(300 * 420 * 4).fill(120) };
    expect(findOutlines(blank, guide, ASPECT, 3)).toEqual([]);
  });

  it('lays the card flat', () => {
    const img = scene(300, 420, leaning, () => 170);
    const flat = layFlat(img, leaning, { x: 0, y: 0, w: 1, h: 1 }, 200, ASPECT);
    const at = (u: number, v: number) => flat.data[(Math.floor(v * flat.height) * flat.width + Math.floor(u * flat.width)) * 4];
    expect(flat.height).toBe(Math.round(200 / ASPECT));
    for (const v of [0.2, 0.5, 0.8]) {
      expect(at(0.02, v)).toBeLessThan(60); // border
      expect(at(0.98, v)).toBeLessThan(60);
      expect(at(0.075, v)).toBeGreaterThan(150); // frame
      expect(at(0.925, v)).toBeGreaterThan(150);
    }
  });
});
