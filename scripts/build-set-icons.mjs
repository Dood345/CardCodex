#!/usr/bin/env node
// Downloads the Magic set symbols the catalog names into public/data/mtg/set-icons/set-<name>.svg.
// Node built-ins only. Usage: node scripts/build-set-icons.mjs [--no-cache] [--check]
//
// Scryfall's set list gives every set an `icon_svg_uri` and says of it: "Hotlinking to this image
// isn't recommended, because it may change slightly over time. You should download it and use it
// locally" (https://scryfall.com/docs/api/sets). So the drawings ship with the app, and the app never
// asks svgs.scryfall.io for one. The catalog build (scripts/build-mtg-catalog.mjs) keeps only the name
// of each set's file (`icon`: "blb", "star") and runs this at its end; many sets share a file (a main
// set, its tokens and its promos), so about 340 files cover the 970 sets that have a symbol.
//
// The files carry a "set-" before the name because Conflux's symbol is named "con": Windows cannot
// hold a file called con.svg (nor aux, nul, prn), and git there cannot add or check one out.
//
// A file already on disk is kept (--no-cache downloads all again); a file no set names is removed.
// Downloads are paced at about eight a second. --check downloads nothing and fails when a named
// file is missing or is not a plain drawing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = path.join(ROOT, 'public', 'data', 'mtg', 'catalog.json');
export const ICON_DIR = path.join(ROOT, 'public', 'data', 'mtg', 'set-icons');
const SOURCE = 'https://svgs.scryfall.io/sets';
const NAME_RE = /^[a-z0-9_-]+$/;
/** The largest drawing is about 20 KB; anything far beyond that is not a set symbol. */
const MAX_BYTES = 100_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The file of a symbol: "con" → "set-con.svg" (see the note on Windows names above; src/data/types.ts builds the same name). */
export const iconFile = (name) => `set-${name}.svg`;

/** The icon names the catalog's sets use, sorted. */
export function iconNames(catalogFile = CATALOG) {
  const { sets } = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
  const names = new Set(sets.map((s) => s.icon).filter(Boolean));
  for (const n of names) if (!NAME_RE.test(n)) throw new Error(`odd icon name in the catalog: ${n}`);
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

/** Downloads what is missing, removes what no set names. Returns the counts. */
export async function syncSetIcons({ noCache = false, log = console.log } = {}) {
  const names = iconNames();
  fs.mkdirSync(ICON_DIR, { recursive: true });
  let fetched = 0;
  let bytes = 0;
  for (const name of names) {
    const file = path.join(ICON_DIR, iconFile(name));
    if (!noCache && fs.existsSync(file)) {
      bytes += fs.statSync(file).size;
      continue;
    }
    const res = await fetch(`${SOURCE}/${name}.svg`);
    if (!res.ok) throw new Error(`${name}.svg: HTTP ${res.status}`);
    const svg = await res.text();
    const problem = iconProblem(svg);
    if (problem) throw new Error(`${name}.svg ${problem}`);
    fs.writeFileSync(file, svg);
    bytes += Buffer.byteLength(svg);
    fetched++;
    if (fetched % 50 === 0) log(`  ${fetched} downloaded...`);
    await sleep(120);
  }
  const wanted = new Set(names.map(iconFile));
  const stale = fs.readdirSync(ICON_DIR).filter((f) => !wanted.has(f));
  for (const f of stale) fs.unlinkSync(path.join(ICON_DIR, f));
  log(`Set symbols: ${names.length} files (${(bytes / 1e6).toFixed(2)} MB), ${fetched} downloaded, ${stale.length} removed`);
  return { files: names.length, fetched, removed: stale.length, bytes };
}

/** What is wrong with the files on disk, one line each; empty when every named symbol is there and plain. */
export function checkSetIcons() {
  const problems = [];
  for (const name of iconNames()) {
    const file = path.join(ICON_DIR, iconFile(name));
    if (!fs.existsSync(file)) problems.push(`${iconFile(name)} is missing`);
    else {
      const problem = iconProblem(fs.readFileSync(file, 'utf8'));
      if (problem) problems.push(`${name}.svg ${problem}`);
    }
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const problems = checkSetIcons();
    for (const p of problems) console.error(p);
    if (problems.length) {
      console.error(`\n${problems.length} set symbol file(s) need \`npm run set-icons\`.`);
      process.exit(1);
    }
    console.log(`Set symbols: all ${iconNames().length} files are in place.`);
  } else {
    await syncSetIcons({ noCache: process.argv.includes('--no-cache') });
  }
}
