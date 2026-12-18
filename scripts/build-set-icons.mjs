#!/usr/bin/env node
// Downloads the small picture that stands for each set, for all three games, into public/data, so that
// the Sets list shows them at once and without a connection. Usage:
//   node scripts/build-set-icons.mjs [--game pokemon|pokemon-logos|mtg|ygo] [--no-cache] [--check]
//
//   Pokémon     the set symbol, as TCGdex serves it (WebP, or PNG for the sets that have only that):
//               public/data/set-symbols/set-<id>.webp|png, for the sets the catalog flags (`symbol`).
//               And the set logo, the wide picture on a set's own page: public/data/set-logos/set-<id>.webp,
//               for the sets the catalog flags (`logo`). As TCGdex serves it, except the ones taller than
//               192 px (the page shows a logo 64 px high, on a screen with three pixels to the point),
//               which are made that tall; the files as downloaded stay in scripts/.cache/set-logos/.
//   Magic       the set symbol as Scryfall draws it: public/data/mtg/set-icons/set-<name>.svg, for the
//               names the catalog's sets carry (`icon`). Many sets share a file (a main set, its tokens
//               and its promos), so about 340 files cover the 970 sets that have a symbol.
//   Yu-Gi-Oh!   the picture of the product (pack, box, tin) from YGOPRODeck, made small:
//               public/data/ygo/set-art/set-<CODE>.webp, at most 132 px a side (the badge is 44 px wide, on
//               a screen with three pixels to the point), for the sets the catalog flags (`img`). The
//               pictures as downloaded (up to 170 KB each, 35 MB in all) stay in scripts/.cache/ygo-set-art/.
//
// Why copies, and not the sources' addresses:
//  - Scryfall says of a set's `icon_svg_uri`: "Hotlinking to this image isn't recommended, because it
//    may change slightly over time. You should download it and use it locally" (scryfall.com/docs/api/sets).
//  - YGOPRODeck's guide: "Do not continually hotlink images directly from this site. Please download and
//    re-host the images yourself." (ygoprodeck.com/api-guide)
//  - TCGdex sets no terms for its assets either way; the copies spare its server a request per set and
//    device, and make the Sets list work offline.
// The pictures are their owners' (Wizards of the Coast, The Pokémon Company, Konami), not this project's,
// and not under its licence: see "Credits and legal" in the README.
//
// Every file is named "set-…" because Conflux's Magic symbol is named "con": Windows cannot hold a file
// called con.svg (nor aux, nul, prn), and git there cannot add or check one out.
//
// A file already on disk is kept (--no-cache downloads all again); a file no set names is removed.
// Downloads are paced: eight a second at most, four for YGOPRODeck. --check downloads nothing and fails
// when a file a set needs is missing or is not what it should be. The catalog builders run this for
// their game at their end. Node built-ins, plus sharp for the Yu-Gi-Oh! thumbnails.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public', 'data');
const CACHE = process.env.CARDCODEX_CACHE_DIR ? path.resolve(process.env.CARDCODEX_CACHE_DIR) : path.join(ROOT, 'scripts', '.cache');
/** Where each game's files go. */
export const SET_PICTURE_DIRS = {
  pokemon: path.join(DATA, 'set-symbols'),
  'pokemon-logos': path.join(DATA, 'set-logos'),
  mtg: path.join(DATA, 'mtg', 'set-icons'),
  ygo: path.join(DATA, 'ygo', 'set-art'),
};
/** The Magic folder, under its first name. */
export const ICON_DIR = SET_PICTURE_DIRS.mtg;
const NAME_RE = /^[A-Za-z0-9._-]+$/;
/** The largest Magic drawing is about 20 KB, the largest Pokémon symbol 5 KB; anything far beyond is not a set symbol. */
const MAX_BYTES = 100_000;
/** The longer side of a Yu-Gi-Oh! thumbnail, in pixels. */
export const YGO_THUMB = 132;
/** The height of a Pokémon set logo that is made smaller, in pixels; a shorter one ships as served. */
export const LOGO_HEIGHT = 192;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(DATA, rel), 'utf8'));

/** The file of a Magic symbol: "con" → "set-con.svg" (src/data/types.ts builds the same name). */
export const iconFile = (name) => `set-${name}.svg`;

/** The Magic icon names the catalog's sets use, sorted. */
export function iconNames() {
  const names = new Set(readJson('mtg/catalog.json').sets.map((s) => s.icon).filter(Boolean));
  for (const n of names) if (!/^[a-z0-9_-]+$/.test(n)) throw new Error(`odd icon name in the catalog: ${n}`);
  return [...names].sort();
}

/**
 * Why `svg` cannot ship, or null when it is a plain drawing. The app only ever paints these as an image
 * mask, where nothing in them can run, but a file from elsewhere is still held to being a drawing:
 * no script, no event handler, nothing that points outside the file.
 */
export function iconProblem(svg) {
  if (svg.length > MAX_BYTES) return `${svg.length} bytes`;
  if (!/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(svg) || !/<\/svg>\s*$/.test(svg)) return 'not an SVG file';
  if (/<script|<foreignObject|<iframe|<image|<use/i.test(svg)) return 'holds more than shapes';
  if (/\son[a-z]+\s*=/i.test(svg)) return 'has an event handler';
  if (/(?:href|src)\s*=\s*["'](?!#)/i.test(svg) || /url\(\s*["']?(?!#)/i.test(svg)) return 'points outside the file';
  return null;
}

/** 'webp', 'png' or 'jpg' by the first bytes of a file, or undefined. */
export function imageKind(data) {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.length);
  if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return undefined;
}

/** Why a picture file cannot ship as `kind`, or null. */
const pictureProblem = (bytes, kind, max = MAX_BYTES) => (bytes.length > max ? `${bytes.length} bytes` : imageKind(bytes) !== kind ? `not a ${kind} picture` : null);

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * What each game ships: `files()` lists { file, url, kind } from the catalog on disk, `problem(bytes, f)`
 * says why a file cannot ship, `make(f)` returns the bytes to write (after a download), `pause` is the
 * wait after each download in ms.
 */
const GAMES = {
  pokemon: {
    label: 'Pokémon set symbols',
    pause: 120,
    files() {
      return readJson('catalog.json')
        .sets.filter((s) => s.symbol)
        .map((s) => {
          const kind = s.symbol === 'png' ? 'png' : 'webp';
          return { file: `set-${s.id}.${kind}`, url: `https://assets.tcgdex.net/en/${s.series}/${s.id}/symbol.${kind}`, kind };
        });
    },
    problem: (bytes, f) => pictureProblem(bytes, f.kind),
    make: (f) => get(f.url),
  },
  'pokemon-logos': {
    label: 'Pokémon set logos',
    pause: 120,
    files() {
      return readJson('catalog.json')
        .sets.filter((s) => s.logo)
        .map((s) => ({ file: `set-${s.id}.webp`, url: `https://assets.tcgdex.net/en/${s.series}/${s.id}/logo.webp`, kind: 'webp', id: s.id }));
    },
    problem: (bytes, f) => pictureProblem(bytes, f.kind, 60_000),
    /** The logo as TCGdex has it is fetched once and kept in the cache; a tall one is made smaller, where that saves bytes. */
    async make(f, { noCache }) {
      const dir = path.join(CACHE, 'set-logos');
      fs.mkdirSync(dir, { recursive: true });
      const raw = path.join(dir, f.file);
      let fetched = false;
      if (noCache || !fs.existsSync(raw)) {
        const bytes = await get(f.url);
        if (imageKind(bytes) !== 'webp') throw new Error(`${f.url} is not a WebP picture`);
        fs.writeFileSync(raw, bytes);
        fetched = true;
      }
      let out = fs.readFileSync(raw);
      const { default: sharp } = await import('sharp');
      if ((await sharp(out).metadata()).height > LOGO_HEIGHT) {
        const small = await sharp(out).resize({ height: LOGO_HEIGHT }).webp({ quality: 85 }).toBuffer();
        if (small.length < out.length) out = small;
      }
      return Object.assign(out, { fromCache: !fetched });
    },
  },
  mtg: {
    label: 'Magic set symbols',
    pause: 120,
    files: () => iconNames().map((name) => ({ file: iconFile(name), url: `https://svgs.scryfall.io/sets/${name}.svg`, kind: 'svg' })),
    problem: (bytes) => iconProblem(bytes.toString('utf8')),
    make: (f) => get(f.url),
  },
  ygo: {
    label: 'Yu-Gi-Oh! product pictures',
    pause: 250,
    files() {
      // Set codes are shared (a booster and its special edition): one picture per code.
      const codes = new Set(readJson('ygo/catalog.json').sets.filter((s) => s.img && s.code).map((s) => s.code));
      return [...codes].sort().map((code) => ({ file: `set-${code}.webp`, url: `https://images.ygoprodeck.com/images/sets/${code}.jpg`, kind: 'webp', code }));
    },
    problem: (bytes, f) => pictureProblem(bytes, f.kind, 30_000),
    /** The picture as YGOPRODeck has it is fetched once and kept in the cache; the small copy is made from that. */
    async make(f, { noCache }) {
      const dir = path.join(CACHE, 'ygo-set-art');
      fs.mkdirSync(dir, { recursive: true });
      const raw = path.join(dir, `set-${f.code}.jpg`);
      let fetched = false;
      if (noCache || !fs.existsSync(raw)) {
        const bytes = await get(f.url);
        if (imageKind(bytes) !== 'jpg') throw new Error(`${f.url} is not a JPEG picture`);
        fs.writeFileSync(raw, bytes);
        fetched = true;
      }
      const { default: sharp } = await import('sharp');
      const out = await sharp(raw).resize(YGO_THUMB, YGO_THUMB, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
      return Object.assign(out, { fromCache: !fetched });
    },
  },
};
export const SET_PICTURE_GAMES = Object.keys(GAMES);

/** The files a game needs, by name. */
export function setPictureFiles(game) {
  const files = GAMES[game].files();
  for (const f of files) if (!NAME_RE.test(f.file)) throw new Error(`odd file name: ${f.file}`);
  return files;
}

/** Downloads what is missing and removes what no set names, for the games given (all by default). Returns the counts per game. */
export async function syncSetIcons({ games = SET_PICTURE_GAMES, noCache = false, log = console.log } = {}) {
  const result = {};
  for (const game of games) {
    const g = GAMES[game];
    const dir = SET_PICTURE_DIRS[game];
    const files = setPictureFiles(game);
    fs.mkdirSync(dir, { recursive: true });
    let made = 0;
    let bytes = 0;
    for (const f of files) {
      const file = path.join(dir, f.file);
      if (!noCache && fs.existsSync(file)) {
        bytes += fs.statSync(file).size;
        continue;
      }
      const out = await g.make(f, { noCache });
      const problem = g.problem(out, f);
      if (problem) throw new Error(`${f.file} ${problem} (${f.url})`);
      fs.writeFileSync(file, out);
      bytes += out.length;
      made++;
      if (made % 50 === 0) log(`  ${g.label}: ${made} made...`);
      if (!out.fromCache) await sleep(g.pause);
    }
    const wanted = new Set(files.map((f) => f.file));
    const stale = fs.readdirSync(dir).filter((f) => !wanted.has(f));
    for (const f of stale) fs.unlinkSync(path.join(dir, f));
    log(`${g.label}: ${files.length} files (${(bytes / 1e6).toFixed(2)} MB), ${made} new, ${stale.length} removed`);
    result[game] = { files: files.length, made, removed: stale.length, bytes };
  }
  return result;
}

/** What is wrong with the files on disk, one line each; empty when every picture a set needs is there and is what it should be. */
export function checkSetIcons(games = SET_PICTURE_GAMES) {
  const problems = [];
  for (const game of games) {
    const dir = SET_PICTURE_DIRS[game];
    for (const f of setPictureFiles(game)) {
      const file = path.join(dir, f.file);
      if (!fs.existsSync(file)) problems.push(`${game}: ${f.file} is missing`);
      else {
        const problem = GAMES[game].problem(fs.readFileSync(file), f);
        if (problem) problems.push(`${game}: ${f.file} ${problem}`);
      }
    }
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--game');
  const games = at > 0 ? [process.argv[at + 1]] : SET_PICTURE_GAMES;
  for (const g of games) {
    if (!GAMES[g]) {
      console.error(`Unknown game "${g}": one of ${SET_PICTURE_GAMES.join(', ')}.`);
      process.exit(1);
    }
  }
  if (process.argv.includes('--check')) {
    const problems = checkSetIcons(games);
    for (const p of problems) console.error(p);
    if (problems.length) {
      console.error(`\n${problems.length} set picture(s) need \`npm run set-icons\`.`);
      process.exit(1);
    }
    for (const g of games) console.log(`${GAMES[g].label}: all ${setPictureFiles(g).length} files are in place.`);
  } else {
    await syncSetIcons({ games, noCache: process.argv.includes('--no-cache') });
  }
}
