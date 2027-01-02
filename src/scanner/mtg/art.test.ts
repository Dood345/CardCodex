import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ART_PAD, ART_SAMPLE, ART_SPEC, decodeArt, encodeArt, pictureDistances, pictureHash, pictureOf, readPicture, type ArtFile } from './art';

/** A card whose picture is a few soft blobs placed by `seed`, `w` px wide, with `pad` (share of the card) of table around it. */
function card(seed: number, w: number, pad = 0, shift = 0) {
  const h = Math.round((w * 88) / 63);
  const W = Math.round(w * (1 + 2 * pad));
  const H = Math.round(h * (1 + 2 * pad));
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / w - pad - shift;
      const v = y / h - pad - shift;
      let l = u < 0 || v < 0 || u > 1 || v > 1 ? 200 : 20;
      if (u > 0.1 && u < 0.9 && v > 0.1 && v < 0.55) {
        l = 110;
        for (let k = 1; k <= 7; k++) l += 70 * Math.sin(seed * k * 1.7 + u * (5 + k) + seed) * Math.cos(seed * k + v * (6 + k * 1.5)) * 0.5;
      }
      data.set([l, l, l, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: H, data };
}
const hashOf = (seed: number) => {
  const c = card(seed, 146);
  return pictureHash(c.data, c.width, c.height);
};

describe('Magic pictures', () => {
  const table = decodeArt({ spec: ART_SPEC, hashes: encodeArt([1, 2, 3].map(hashOf)), of: { hml: { '3a': 0, '3b': 1 } } });

  it('survive being written to the file', () => {
    expect([...table.words]).toEqual([1, 2, 3].flatMap(hashOf));
    expect(pictureOf(table, 'hml', '3b')).toBe(1);
    expect(pictureOf(table, 'hml', '4')).toBeUndefined();
    expect(() => decodeArt({ spec: 'other', hashes: '', of: {} })).toThrow();
  });

  it('tell which of a card\'s pictures it shows, also when its edges are a little off', () => {
    for (const shift of [0, 0.02, -0.025]) {
      const img = card(2, ART_SAMPLE / (1 + 2 * ART_PAD), ART_PAD, shift);
      const read = readPicture(pictureDistances(img, [0, 1, 2], table));
      expect([...read!.same]).toEqual([1]);
      expect([...read!.other].sort()).toEqual([0, 2]);
    }
  });

  it('say nothing of a picture that is none of them', () => {
    expect(readPicture(new Map([[0, 19], [1, 24]]))).toBeUndefined();
    expect(readPicture(new Map())).toBeUndefined();
  });

  it('leave the same picture, printed a little differently, in doubt', () => {
    const read = readPicture(new Map([[0, 4], [1, 6], [2, 8], [3, 25]]))!;
    expect([...read.same]).toEqual([0, 1]);
    expect([...read.other]).toEqual([3]);
  });

  it('are on file for the two Bureaucrats of Homelands', () => {
    const file = JSON.parse(fs.readFileSync('public/data/mtg/art.json', 'utf8')) as ArtFile;
    const shipped = decodeArt(file);
    const [a, b] = [pictureOf(shipped, 'hml', '3a')!, pictureOf(shipped, 'hml', '3b')!];
    expect(a).not.toBe(b);
    expect(Math.max(a, b) * 2 + 1).toBeLessThan(shipped.words.length);
  });
});
