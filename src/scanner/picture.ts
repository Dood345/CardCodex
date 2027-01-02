/** A canvas as the picture a game's own card reader works on (`ScanMatcher.readCard`). Browser only. */
import { sampleRgba, type RgbaImage } from './grid';
import type { TextRecognizer } from './recognizer';
import type { Box, CardPicture } from './types';

/** sampleRgba keeps a canvas per slot; this one is the reader's own. */
const SLOT = 3;
/** Width the whole picture is looked at to find the card's edges. */
export const FIND_WIDTH = 200;

export function canvasPicture(source: HTMLCanvasElement, recognizer: TextRecognizer): CardPicture {
  return {
    w: source.width,
    h: source.height,
    sample: (region, width) => sampleRgba(source, region, width, SLOT),
    recognize(img: RgbaImage) {
      const sheet = document.createElement('canvas');
      sheet.width = img.width;
      sheet.height = img.height;
      const ctx = sheet.getContext('2d')!;
      const px = ctx.createImageData(img.width, img.height);
      px.data.set(img.data);
      ctx.putImageData(px, 0, 0);
      return recognizer.recognize(sheet);
    },
  };
}

/** The card on a photo that came without a guide: its four edges where they show, else the largest card-shaped box in the middle. */
export function findCard(source: HTMLCanvasElement, aspect: number): Box {
  const { width: W, height: H } = source;
  return cardOn(sampleRgba(source, { x: 0, y: 0, w: W, h: H }, FIND_WIDTH, SLOT), W, H, aspect);
}

/** The smallest share of the picture's width (or height, whichever binds) a card is looked for at. */
const MIN_SHARE = 0.4;
/** Mean edge strength, in grey levels per pixel, below which no card is seen. */
const MIN_EDGE = 5;
/** How much a larger box is preferred: the power of its size in the score. */
const SIZE_PULL = 2;

/**
 * `findCard` on a small copy of the W × H picture, FIND_WIDTH px wide. Every upright box of a card's shape is
 * tried; it scores by the change of brightness along its four sides. A card's frame has edges too, a little
 * inside its own, so of boxes that score about alike the larger wins.
 */
export function cardOn(img: RgbaImage, W: number, H: number, aspect: number): Box {
  const w = img.width;
  const h = img.height;
  const k = W / w;
  const luma = new Float32Array(w * h);
  for (let i = 0; i < luma.length; i++) luma[i] = 0.299 * img.data[i * 4] + 0.587 * img.data[i * 4 + 1] + 0.114 * img.data[i * 4 + 2];
  // Running sums of the steepest change within a pixel or two: down each column for upright edges, along each row for level ones.
  const reach = 2;
  const down = new Float32Array((h + 1) * w);
  const along = new Float32Array((w + 1) * h);
  const dx = new Float32Array(w * h);
  const dy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      dx[y * w + x] = Math.min(60, Math.abs(luma[y * w + x + 1] - luma[y * w + x - 1]));
      dy[y * w + x] = Math.min(60, Math.abs(luma[(y + 1) * w + x] - luma[(y - 1) * w + x]));
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0;
      let b = 0;
      for (let d = -reach; d <= reach; d++) {
        if (x + d >= 0 && x + d < w) a = Math.max(a, dx[y * w + x + d]);
        if (y + d >= 0 && y + d < h) b = Math.max(b, dy[(y + d) * w + x]);
      }
      down[(y + 1) * w + x] = down[y * w + x] + a;
      along[y * (w + 1) + x + 1] = along[y * (w + 1) + x] + b;
    }
  }
  const upright = (x: number, y0: number, y1: number) => (down[y1 * w + x] - down[y0 * w + x]) / (y1 - y0);
  const level = (y: number, x0: number, x1: number) => (along[y * (w + 1) + x1] - along[y * (w + 1) + x0]) / (x1 - x0);
  const widest = Math.min(w, Math.floor(h * aspect));
  let best = { x: 0, y: 0, w: 0, h: 0, score: 0 };
  for (let cw = Math.ceil(widest * MIN_SHARE); cw <= widest; cw += 2) {
    const ch = Math.round(cw / aspect);
    for (let y = 0; y + ch <= h; y += 2) {
      for (let x = 0; x + cw <= w; x += 2) {
        const sides = [upright(x, y, y + ch), upright(x + cw - 1, y, y + ch), level(y, x, x + cw), level(Math.min(h - 1, y + ch - 1), x, x + cw)];
        const least = Math.min(...sides);
        if (least < MIN_EDGE) continue;
        const score = (least + (sides[0] + sides[1] + sides[2] + sides[3]) / 4) * Math.pow(cw / widest, SIZE_PULL);
        if (score > best.score) best = { x, y, w: cw, h: ch, score };
      }
    }
  }
  if (best.score > 0) return { x: best.x * k, y: best.y * k, w: best.w * k, h: best.h * k };
  const bh = Math.min(H, W / aspect);
  return { x: (W - bh * aspect) / 2, y: (H - bh) / 2, w: bh * aspect, h: bh };
}
