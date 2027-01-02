#!/usr/bin/env node
/**
 * Builds public/data/mtg/art.json (`npm run art:mtg`): a 64-bit picture hash of every picture of the Magic
 * cards that print no collector number somewhere (before Exodus, June 1998) and come in several pictures.
 * The scanner compares them with a card it has already named, to tell that card's printings apart
 * (src/scanner/mtg/art.ts): Homelands prints Aysen Bureaucrats twice, alike but for the picture.
 *
 *   npm run catalog:mtg          # first: the list of printings and Scryfall's bulk file
 *   npm run art:mtg              # [--rate 10] [--limit N]
 *
 * One picture per illustration, Scryfall's "small" (146×204), is downloaded once into scripts/.cache/mtg-art/.
 * Reruns take up where they stopped.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import sharp from 'sharp';
import { writeDataManifest } from './data-manifest.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, 'scripts', '.cache');
const PICTURES = path.join(CACHE, 'mtg-art');
const OUT = path.join(ROOT, 'public', 'data', 'mtg', 'art.json');
const opt = (name, def) => (process.argv.includes(name) ? Number(process.argv[process.argv.indexOf(name) + 1]) : def);
const RATE = opt('--rate', 10);
const LIMIT = opt('--limit', Infinity);
const WORKERS = 4;
/** Collector numbers are printed from Exodus on. */
const NUMBERED_FROM = '1998-06-15';

const bulk = fs
  .readdirSync(path.join(CACHE, 'mtg'))
  .filter((f) => /^default-cards-.*\.jsonl\.gz$/.test(f))
  .sort()
  .at(-1);
if (!bulk) throw new Error('No Scryfall bulk file in scripts/.cache/mtg: run `npm run catalog:mtg` first.');

const vite = await createServer({ configFile: path.join(ROOT, 'vite.config.ts'), root: ROOT, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
const load = (p) => vite.ssrLoadModule(path.join(ROOT, p));
const { expandMtgCatalog } = await load('src/games/mtg/catalog.ts');
const { ART_SPEC, encodeArt, pictureHash } = await load('src/scanner/mtg/art.ts');
const known = new Set(expandMtgCatalog(JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/mtg/catalog.json'), 'utf8'))).cards.map((c) => c.id));

/** A picture in the ordinary frame is hashed where the scanner looks; lower is better. */
const plainness = (c) => (c.border_color === 'borderless' ? 4 : 0) + (c.full_art ? 4 : 0) + (c.frame_effects?.length ? 2 : 0) + (c.promo ? 1 : 0);
const cards = new Map();
for await (const line of readline.createInterface({ input: fs.createReadStream(path.join(CACHE, 'mtg', bulk)).pipe(zlib.createGunzip()) })) {
  if (!line.startsWith('{')) continue;
  const c = JSON.parse(line.replace(/,$/, ''));
  if (!known.has(`mtg:${c.set}-${c.collector_number}`)) continue;
  const face = c.card_faces?.[0];
  const picture = c.illustration_id ?? face?.illustration_id;
  const url = (c.image_uris ?? face?.image_uris)?.small;
  if (!picture || !url || c.image_status === 'placeholder') continue;
  const oid = c.oracle_id ?? face?.oracle_id;
  const card = cards.get(oid) ?? { pictures: new Map(), printings: [], early: false };
  cards.set(oid, card);
  card.early ||= c.released_at < NUMBERED_FROM;
  card.printings.push({ set: c.set, num: c.collector_number, picture });
  const plain = plainness(c);
  const seen = card.pictures.get(picture);
  if (!seen || plain < seen.plain || (plain === seen.plain && c.released_at < seen.date)) card.pictures.set(picture, { url, plain, date: c.released_at });
}
const wanted = [...cards.values()].filter((c) => c.early && c.pictures.size > 1).slice(0, LIMIT);
const pictures = new Map(wanted.flatMap((c) => [...c.pictures].map(([id, p]) => [id, p.url])));
console.log(`${wanted.length} cards, ${pictures.size} pictures, ${wanted.reduce((n, c) => n + c.printings.length, 0)} printings`);

fs.mkdirSync(PICTURES, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const todo = [...pictures].filter(([id]) => !fs.existsSync(path.join(PICTURES, `${id}.jpg`)));
let next = Date.now();
let got = 0;
const lost = [];
await Promise.all(
  Array.from({ length: WORKERS }, async () => {
    for (let job = todo.shift(); job; job = todo.shift()) {
      const [id, url] = job;
      for (let attempt = 1; ; attempt++) {
        next = Math.max(next + 1000 / RATE, Date.now());
        await sleep(next - Date.now());
        const res = await fetch(url, { headers: { 'User-Agent': 'card-scanner-build/1.0', Accept: 'image/*' } }).catch(() => undefined);
        if (res?.ok) {
          const file = path.join(PICTURES, `${id}.jpg`);
          fs.writeFileSync(`${file}.part`, Buffer.from(await res.arrayBuffer()));
          fs.renameSync(`${file}.part`, file);
          if (++got % 500 === 0) console.log(`${got} downloaded, ${todo.length} to go`);
          break;
        }
        if (res?.status === 404 || attempt === 5) {
          lost.push(`${id} ${res?.status ?? 'no answer'}`);
          break;
        }
        await sleep(2000 * attempt);
      }
    }
  }),
);
if (lost.length) console.log(`${lost.length} pictures could not be had:`, lost.slice(0, 5).join(', '));

const index = new Map();
const hashes = [];
for (const id of pictures.keys()) {
  const file = path.join(PICTURES, `${id}.jpg`);
  if (!fs.existsSync(file)) continue;
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  index.set(id, hashes.length);
  hashes.push(pictureHash(data, info.width, info.height));
}
const of = {};
for (const c of wanted) for (const p of c.printings) if (index.has(p.picture)) (of[p.set] ??= {})[p.num] = index.get(p.picture);
fs.writeFileSync(OUT, JSON.stringify({ version: 1, game: 'mtg', spec: ART_SPEC, builtAt: new Date().toISOString(), pictures: hashes.length, hashes: encodeArt(hashes), of }));
writeDataManifest();
console.log(`wrote ${path.relative(ROOT, OUT)}: ${hashes.length} pictures, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
await vite.close();
process.exit(0);
