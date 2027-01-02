/**
 * Which of a Magic card's own pictures is on the card in hand.
 *
 * Pictures do not find Magic cards: most printings share theirs with another. But once the card is named, its
 * printings with another picture are ruled out at a glance, and some differ in nothing else (Homelands prints
 * Aysen Bureaucrats twice: same artist, symbol and year). public/data/mtg/art.json (scripts/build-mtg-art.mjs)
 * holds a 64-bit difference hash of every picture of the cards that print no collector number somewhere.
 */
import type { RgbaImage } from '../grid';
import { alignmentProbes, CARD_WINDOW, hashCardIn, lumaImage, popcount32, type HashWindow } from '../hash';

/** Names the window and the hash; a table made for another is not used. */
export const ART_SPEC = 'dhash-9x8-luma-art-mtg-v1';
/** Inside the picture box of every frame since 1993, as shares of the card. */
const WINDOW: HashWindow = { x: 0.15, y: 0.14, w: 0.7, h: 0.36 };

export interface ArtFile {
  spec: string;
  /** base64, 8 bytes a picture, the words big-endian. */
  hashes: string;
  /** Set id → collector number → index of its picture. */
  of: Record<string, Record<string, number>>;
}

export interface ArtTable {
  /** Two words a picture. */
  words: Uint32Array;
  of: ArtFile['of'];
}

/** The hash of a picture of a whole card, as the table holds it. */
export function pictureHash(data: ArrayLike<number>, width: number, height: number): [number, number] {
  const h = hashCardIn(lumaImage(data, width, height), CARD_WINDOW, WINDOW);
  return [h[2], h[3]];
}

export function encodeArt(hashes: readonly (readonly [number, number])[]): string {
  const bytes = hashes.flatMap((h) => h.flatMap((w) => [w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255]));
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.slice(i, i + 8192));
  return btoa(s);
}

export function decodeArt(file: ArtFile): ArtTable {
  if (file.spec !== ART_SPEC) throw new Error(`picture table ${file.spec}, expected ${ART_SPEC}`);
  const s = atob(file.hashes);
  const words = new Uint32Array(s.length / 4);
  for (let i = 0; i < words.length; i++) words[i] = ((s.charCodeAt(i * 4) << 24) | (s.charCodeAt(i * 4 + 1) << 16) | (s.charCodeAt(i * 4 + 2) << 8) | s.charCodeAt(i * 4 + 3)) >>> 0;
  return { words, of: file.of };
}

/** Index of a printing's picture in the table, or undefined when it holds none. */
export const pictureOf = (table: ArtTable, set: string, num: string): number | undefined => table.of[set]?.[num];

/** Margin to sample around the card, as a share of it, and the width the whole sample is taken at. */
export const ART_PAD = 0.06;
export const ART_SAMPLE = 200;
/** The card's edges are known to a few percent; a hash loses some 13 of its bits for each one it is off. */
const PROBES = alignmentProbes(CARD_WINDOW, { shifts: [-0.04, -0.03, -0.02, -0.01, 0, 0.01, 0.02, 0.03, 0.04], scales: [0.94, 0.96, 0.98, 1, 1.02, 1.04] });

/** Bits (of 64) between the picture on the card in `img` (the card with `ART_PAD` around it) and each of `pictures`. */
export function pictureDistances(img: RgbaImage, pictures: Iterable<number>, table: ArtTable): Map<number, number> {
  const out = new Map<number, number>();
  for (const p of pictures) out.set(p, 64);
  const luma = lumaImage(img.data, img.width, img.height);
  const k = 1 + 2 * ART_PAD;
  for (const pr of PROBES) {
    const h = hashCardIn(luma, { x: (pr.x + ART_PAD) / k, y: (pr.y + ART_PAD) / k, w: pr.w / k, h: pr.h / k }, WINDOW);
    for (const [p, best] of out) {
      const d = popcount32((h[2] ^ table.words[p * 2]) >>> 0) + popcount32((h[3] ^ table.words[p * 2 + 1]) >>> 0);
      if (d < best) out.set(p, d);
    }
  }
  return out;
}

/** The picture is recognised at this distance or less. */
export const PICTURE_MAX = 13;
/** One this close to the best may be the same picture (cropped or coloured anew); one this far off is another. */
const SAME_WITHIN = 3;
const OTHER_BEYOND = 6;

export interface PictureClue {
  /** Pictures that are the one on the card, and those that are not. Any other is in doubt. */
  same: ReadonlySet<number>;
  other: ReadonlySet<number>;
}

/** What the distances say, or undefined when the card shows none of the pictures well enough. */
export function readPicture(distances: ReadonlyMap<number, number>): PictureClue | undefined {
  const best = Math.min(...distances.values());
  if (!distances.size || best > PICTURE_MAX) return undefined;
  const pick = (ok: (d: number) => boolean) => new Set([...distances].filter(([, d]) => ok(d)).map(([p]) => p));
  return { same: pick((d) => d <= best + SAME_WITHIN), other: pick((d) => d >= best + OTHER_BEYOND) };
}
