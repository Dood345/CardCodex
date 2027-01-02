#!/usr/bin/env node
/**
 * Magic scan benchmark: which printing does the app's Magic reader name for a card whose printing is known?
 *
 *   node scripts/mtg-scan-bench.mjs                 # every sampled card, both conditions
 *   node scripts/mtg-scan-bench.mjs --limit 10      # the first 10 of each era
 *   node scripts/mtg-scan-bench.mjs --only photo    # one condition: clean | photo | hand | real
 *   node scripts/mtg-scan-bench.mjs --verbose       # one line per card that is not first
 *   node scripts/mtg-scan-bench.mjs --set           # as if the user had chosen the card's set before scanning
 *   node scripts/mtg-scan-bench.mjs --old           # the text of the whole picture, as the live camera reads it
 *   node scripts/mtg-scan-bench.mjs --no-guide      # as a photo from the gallery: the reader finds the card itself
 *   node scripts/mtg-scan-bench.mjs --mlkit         # the phone's text engine, by way of scripts/mlkit-sheets.mjs
 *   node scripts/mtg-scan-bench.mjs --fresh         # read the text again instead of reusing the cached lines
 *
 * The sample is 40 printings from each of four eras (by what the cards print), drawn by a fixed rule from
 * Scryfall's bulk file (scripts/.cache/mtg/, `npm run catalog:mtg`), only cards printed in more than one
 * set. Half are "tuning", half "held-out": change the code against the first, judge it by the second.
 * Images (Scryfall "large", 672×936) are downloaded once into scripts/.cache/mtg-scan/.
 *
 * "clean" is the scan in a plain frame; "photo" the same card tilted, blurred, dimmed, with glare and
 * noise; "hand" is how a card really sits in the guide: 80 to 100 % of its size, off the middle, turned and
 * leaning away, over a table whose edge runs behind it. None is a phone photo: the text engine here is Tesseract, the phone's is ML Kit. Real photos go
 * into scripts/.cache/mtg-real/ as <set>-<number>[_anything].jpg and are read as well when there are any.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import os from 'node:os';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createServer } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, 'scripts', '.cache');
const DIR = path.join(CACHE, 'mtg-scan');
const REAL = path.join(CACHE, 'mtg-real');
const args = process.argv.slice(2);
const opt = (name, dflt) => (args.includes(name) ? args[args.indexOf(name) + 1] : dflt);
const LIMIT = Number(opt('--limit', '40'));
const ONLY = opt('--only', '');
const VERBOSE = args.includes('--verbose');
const FRESH = args.includes('--fresh');
const MLKIT = args.includes('--mlkit');
const NO_GUIDE = args.includes('--no-guide');
const PER_ERA = 40;
/** The snapped photo as the app hands it over: a card guide with a quarter of its size around it, 1600 px wide. */
const FRAME_W = 1600;
const PAD = 0.25;
const GUIDE_W = Math.round(FRAME_W / (1 + 2 * PAD));
const GUIDE_H = Math.round((GUIDE_W * 88) / 63);
const FRAME_H = Math.round(GUIDE_H * (1 + 2 * PAD));
const GUIDE = { x: Math.round((FRAME_W - GUIDE_W) / 2), y: Math.round((FRAME_H - GUIDE_H) / 2), w: GUIDE_W, h: GUIDE_H };

const ERAS = ['before Apr 1995', '1995 to mid-1998', 'mid-1998 to mid-2014', 'mid-2014 on'];
const eraOf = (d) => (d < '1995-04-01' ? 0 : d < '1998-06-15' ? 1 : d < '2014-07-18' ? 2 : 3);
const order = (s) => crypto.createHash('sha1').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sample() {
  const file = path.join(DIR, 'sample.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const bulk = fs.readdirSync(path.join(CACHE, 'mtg')).filter((f) => f.startsWith('default-cards-')).sort().at(-1);
  if (!bulk) throw new Error('No Scryfall bulk file in scripts/.cache/mtg: run `npm run catalog:mtg` first.');
  const rows = [];
  const sets = new Map();
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(CACHE, 'mtg', bulk)).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  for await (const l of rl) {
    const line = l.trim().replace(/,$/, '');
    if (!line.startsWith('{')) continue;
    const c = JSON.parse(line);
    if (c.digital || !c.games?.includes('paper') || c.layout !== 'normal' || c.oversized || c.lang !== 'en' || c.set_type === 'memorabilia') continue;
    if (/^Basic /.test(c.type_line) || c.set === 'plst' || c.set === 'ulst' || c.set === 'sum') continue;
    (sets.get(c.oracle_id) ?? sets.set(c.oracle_id, new Set()).get(c.oracle_id)).add(c.set);
    if (c.image_status !== 'highres_scan' || !c.image_uris?.large) continue;
    rows.push({ id: `mtg:${c.set}-${c.collector_number}`, oid: c.oracle_id, name: c.name, era: eraOf(c.released_at), url: c.image_uris.large });
  }
  const out = [];
  for (let e = 0; e < ERAS.length; e++) {
    const pool = rows.filter((r) => r.era === e && sets.get(r.oid).size > 1).sort((a, b) => (order(a.id) < order(b.id) ? -1 : 1));
    pool.slice(0, PER_ERA).forEach((r, i) => out.push({ ...r, group: i % 2 ? 'held-out' : 'tuning' }));
  }
  fs.writeFileSync(file, JSON.stringify(out, null, 1));
  return out;
}

const fileOf = (id) => id.slice(4).replace(/[^a-z0-9-]/gi, '_');

async function image(row) {
  const file = path.join(DIR, `${fileOf(row.id)}.jpg`);
  if (!fs.existsSync(file)) {
    // Scryfall turns away a library's default User-Agent: it wants one that names the program.
    const res = await fetch(row.url, { headers: { 'User-Agent': 'card-scan-benchmark/1.0', Accept: 'image/jpeg,*/*;q=0.8' } });
    if (!res.ok) throw new Error(`${row.url}: HTTP ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    await sleep(120);
  }
  return file;
}

/** A repeatable stream of numbers in 0..1 from a string. */
function rng(seed) {
  let a = parseInt(order(seed).slice(0, 8), 16);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The card held by hand: its corners fall where a leaning camera puts them (kept beside the picture as truth). */
async function handFrame(row) {
  const out = path.join(DIR, `${fileOf(row.id)}.hand.v1.jpg`);
  if (fs.existsSync(out)) return out;
  const { quadMap } = await load('src/scanner/outline.ts');
  const r = rng(`hand ${row.id}`);
  const size = 0.8 + r() * 0.2;
  const turn = ((r() - 0.5) * 8 * Math.PI) / 180;
  const cx = GUIDE.x + GUIDE.w * (0.5 + (r() - 0.5) * 0.1);
  const cy = GUIDE.y + GUIDE.h * (0.5 + (r() - 0.5) * 0.1);
  const lean = (r() - 0.5) * 0.16; // the top this much narrower than the bottom, or wider
  const side = (r() - 0.5) * 0.06;
  const short = 1 - r() * 0.04;
  const corner = (u, v) => {
    const x = u * GUIDE.w * size * 0.5 * (1 + lean * 0.5 * v);
    const y = v * GUIDE.h * size * 0.5 * short * (1 + side * 0.5 * u);
    return { x: cx + x * Math.cos(turn) - y * Math.sin(turn), y: cy + x * Math.sin(turn) + y * Math.cos(turn) };
  };
  const quad = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  const src = await sharp(await image(row)).resize(GUIDE.w, GUIDE.h, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  // A light table whose edge runs behind the card, and something dark below it; or the other way round.
  const shades = r() < 0.5 ? [150 + r() * 60, 20 + r() * 25] : [30 + r() * 40, 140 + r() * 60];
  const edgeY = FRAME_H * (0.15 + r() * 0.75);
  const edgeSlope = (r() - 0.5) * 0.4;
  // For every pixel of the frame, where on the card it falls: the inverse of the map from card to frame.
  const inv = inverse(quadMap(quad));
  const px = Buffer.alloc(FRAME_W * FRAME_H * 3);
  const dim = 0.72 + r() * 0.26;
  const gx = r() * FRAME_W;
  const gy = r() * FRAME_H;
  for (let y = 0; y < FRAME_H; y++) {
    for (let x = 0; x < FRAME_W; x++) {
      const { u, v } = inv(x + 0.5, y + 0.5);
      const o = (y * FRAME_W + x) * 3;
      const glare = 50 * Math.max(0, 1 - Math.hypot(x - gx, y - gy) / 700);
      const du = Math.min(u, 1 - u) * 63;
      const dv = Math.min(v, 1 - v) * 88;
      const inside = du > 0 && dv > 0 && !(du < 3 && dv < 3 && Math.hypot(3 - du, 3 - dv) > 3);
      const shade = shades[y > edgeY + edgeSlope * (x - FRAME_W / 2) ? 1 : 0];
      for (let c = 0; c < 3; c++) {
        const val = inside ? src[(Math.min(GUIDE.h - 1, Math.floor(v * GUIDE.h)) * GUIDE.w + Math.min(GUIDE.w - 1, Math.floor(u * GUIDE.w))) * 3 + c] : shade;
        px[o + c] = Math.max(0, Math.min(255, val * dim + glare));
      }
    }
  }
  const soft = await sharp(px, { raw: { width: FRAME_W, height: FRAME_H, channels: 3 } }).blur(1.1 + r() * 0.9).raw().toBuffer();
  for (let i = 0; i < soft.length; i++) soft[i] = Math.max(0, Math.min(255, soft[i] + (r() + r() - 1) * 14));
  fs.writeFileSync(out.replace(/jpg$/, 'json'), JSON.stringify(quad));
  await sharp(soft, { raw: { width: FRAME_W, height: FRAME_H, channels: 3 } }).jpeg({ quality: 86 }).toFile(out);
  return out;
}

/** The inverse of a projective map given by its values at the unit square. */
function inverse(map) {
  // Recover the 3×3 matrix from four points, then invert it.
  const [a, b, c, d] = [map(0, 0), map(1, 0), map(1, 1), map(0, 1)];
  const sx = a.x - b.x + c.x - d.x;
  const sy = a.y - b.y + c.y - d.y;
  const det = (b.x - c.x) * (d.y - c.y) - (d.x - c.x) * (b.y - c.y);
  const g = (sx * (d.y - c.y) - (d.x - c.x) * sy) / det;
  const h = ((b.x - c.x) * sy - sx * (b.y - c.y)) / det;
  const m = [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h, 1];
  const i = [
    m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
    m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
    m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
  ];
  return (x, y) => {
    const w = i[6] * x + i[7] * y + i[8];
    return { u: (i[0] * x + i[1] * y + i[2]) / w, v: (i[3] * x + i[4] * y + i[5]) / w };
  };
}

/** The frame the app would read, as a JPEG file. */
async function frame(row, condition) {
  if (condition === 'hand') return handFrame(row);
  const out = path.join(DIR, `${fileOf(row.id)}.${condition}.v1.jpg`);
  if (fs.existsSync(out)) return out;
  const src = await image(row);
  const r = rng(row.id);
  const photo = condition === 'photo';
  const scale = photo ? 0.94 + r() * 0.05 : 1;
  const w = Math.round(GUIDE.w * scale);
  const h = Math.round(GUIDE.h * scale);
  const mask = Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${Math.round(w * 0.045)}" fill="#fff"/></svg>`);
  let card = await sharp(src).resize(w, h, { fit: 'fill' }).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const tilt = photo ? (r() - 0.5) * 5 : 0;
  if (tilt) card = await sharp(card).rotate(tilt, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const m = await sharp(card).metadata();
  const left = Math.round((FRAME_W - m.width) / 2 + (photo ? (r() - 0.5) * 50 : 0));
  const top = Math.round((FRAME_H - m.height) / 2 + (photo ? (r() - 0.5) * 50 : 0));
  const layers = [{ input: card, left, top }];
  if (photo) {
    const gx = Math.round(20 + r() * 60);
    const gy = Math.round(10 + r() * 80);
    layers.push({
      input: Buffer.from(
        `<svg width="${FRAME_W}" height="${FRAME_H}"><defs><radialGradient id="g" cx="${gx}%" cy="${gy}%" r="38%"><stop offset="0" stop-color="#fff" stop-opacity="0.42"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
      ),
      left: 0,
      top: 0,
    });
  }
  let img = sharp({ create: { width: FRAME_W, height: FRAME_H, channels: 3, background: photo ? '#6b5a48' : '#808080' } }).composite(layers);
  if (photo) {
    const flat = await img.blur(1.1 + r() * 0.7).modulate({ brightness: 0.8 + r() * 0.2, saturation: 0.85 }).raw().toBuffer({ resolveWithObject: true });
    const d = flat.data;
    for (let i = 0; i < d.length; i++) d[i] = Math.max(0, Math.min(255, d[i] + (r() + r() - 1) * 14));
    img = sharp(d, { raw: flat.info });
  }
  await img.jpeg({ quality: photo ? 86 : 92 }).toFile(out);
  return out;
}

fs.mkdirSync(DIR, { recursive: true });
const rows = await sample();
const vite = await createServer({ configFile: path.join(ROOT, 'vite.config.ts'), root: ROOT, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true, hmr: false } });
const load = (p) => vite.ssrLoadModule(path.join(ROOT, p));
const { TesseractRecognizer } = await load('src/scanner/tesseract.ts');
const { expandMtgCatalog } = await load('src/games/mtg/catalog.ts');
const reader = await load('scripts/mtg-scan-reader.mjs');
const catalog = expandMtgCatalog(JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/mtg/catalog.json'), 'utf8')));
fs.mkdirSync(path.join(CACHE, 'tess'), { recursive: true });
// Several text engines side by side, half the processor's threads at most: reading is nearly all the time this takes.
const WORKERS = Math.max(1, Math.min(6, os.cpus().length >> 1));
const recognizers = Array.from({ length: WORKERS }, () => new TesseractRecognizer({ cachePath: path.join(CACHE, 'tess') }));
await recognizers[0].init(); // the first one puts the language model in the cache for the rest
let turn = 0;
/** `fn` over `items`, WORKERS at a time, results in order. */
async function pool(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

/** The text engine over a picture or part of one, cached beside the picture: the engine is slow and does not change. */
async function read(file, region, width) {
  const key = region ? `.${[region.x, region.y, region.w, region.h].map(Math.round).join('_')}_${width}` : '';
  if (MLKIT) {
    const at = path.join(DIR, 'sheets', path.basename(file).replace(/\.[^.]+$/, ''));
    if (fs.existsSync(`${at}.mlkit.json`)) return JSON.parse(fs.readFileSync(`${at}.mlkit.json`, 'utf8'));
    fs.copyFileSync(file, `${at}.jpg`);
    unread++;
    return [];
  }
  const cached = `${file}${key}.lines.json`;
  if (!FRESH && fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'));
  const input = region
    ? await sharp(file).extract({ left: Math.round(region.x), top: Math.round(region.y), width: Math.round(region.w), height: Math.round(region.h) }).resize({ width }).jpeg({ quality: 92 }).toBuffer()
    : file;
  const lines = await recognizers[turn++ % WORKERS].recognize(input);
  fs.writeFileSync(cached, JSON.stringify(lines));
  return lines;
}

let unread = 0;
/** The engine over pixels (the reader's sheet), cached by their content. */
async function recognize(px, width, height, key) {
  const dir = path.join(DIR, 'sheets');
  fs.mkdirSync(dir, { recursive: true });
  const cached = path.join(dir, `${key}${MLKIT ? '.mlkit' : ''}.json`);
  if ((MLKIT || !FRESH) && fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'));
  if (MLKIT) {
    // Left for scripts/mlkit-sheets.mjs, as the app hands it to ML Kit; this card counts as unread until then.
    await sharp(px, { raw: { width, height, channels: 4 } }).flatten().jpeg({ quality: 85 }).toFile(path.join(dir, `${key}.jpg`));
    unread++;
    return [];
  }
  const png = await sharp(px, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 1 }).toBuffer();
  const lines = await recognizers[turn++ % WORKERS].recognize(png);
  fs.writeFileSync(cached, JSON.stringify(lines));
  return lines;
}
const ctx = await reader.setup({ load, catalog, root: ROOT, read, recognize, sharp });
const results = [];
async function run(row, condition, file, guide) {
  const t0 = performance.now();
  const c = await reader.readCard(ctx, file, guide, /^mtg:(.+?)-/.exec(row.id)[1]);
  const ms = performance.now() - t0;
  const ids = c ? [c.card.id, ...c.alternatives.map((a) => a.card.id)] : [];
  const rank = ids.indexOf(row.id);
  const named = !!c && c.card.name === row.name;
  // A promo with the ordinary card's number, code and symbol and a stamp on the picture: the list says so, the reader cannot.
  const stamped = !!c && row.id.replace(/^mtg:p(.+?)[a-z]$/, 'mtg:$1') === c.card.id && row.id !== c.card.id;
  results.push({ row, condition, rank, named, stamped, confident: !!c?.confident, ms });
  if (VERBOSE && rank !== 0) console.log(`${condition} ${row.group} ${ERAS[row.era]}: ${row.id} "${row.name}" → ${c ? `${c.card.id} "${c.card.name}"${c.confident ? ' SURE' : ''} [${c.evidence.join('; ')}] right one ${rank < 0 ? 'not offered' : `is #${rank + 1}`}` : 'nothing'}`);
}
for (const condition of ['clean', 'photo', 'hand']) {
  if (ONLY && ONLY !== condition) continue;
  const taken = [0, 0, 0, 0];
  const todo = rows.filter((row) => taken[row.era]++ < LIMIT);
  await pool(todo, async (row) => run(row, condition, await frame(row, condition), NO_GUIDE ? undefined : GUIDE));
}
if (fs.existsSync(REAL) && (!ONLY || ONLY === 'real')) {
  const byId = new Map(catalog.cards.map((c) => [c.id, c]));
  const date = new Map(catalog.sets.map((s) => [s.id, s.releaseDate]));
  for (const f of fs.readdirSync(REAL).filter((x) => /\.(jpe?g|png|webp)$/i.test(x)).sort()) {
    const id = `mtg:${f.replace(/\.[^.]+$/, '').replace(/_.*$/, '')}`;
    const card = byId.get(id);
    if (!card) {
      console.log(`real: ${f} names no printing (${id})`);
      continue;
    }
    await run({ id, name: card.name, era: eraOf(date.get(card.set) ?? ''), group: 'real' }, 'real', path.join(REAL, f), undefined);
  }
}
await Promise.all(recognizers.map((r) => r.dispose()));
await vite.close();

if (unread) console.log(`${unread} sheets wait for ML Kit: run scripts/mlkit-sheets.mjs, then this again`);
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-');
for (const condition of ['clean', 'photo', 'hand', 'real']) {
  for (const group of ['tuning', 'held-out', 'real']) {
    const table = {};
    for (let e = 0; e <= ERAS.length; e++) {
      const rs = results.filter((r) => r.condition === condition && r.row.group === group && (e === ERAS.length || r.row.era === e));
      if (!rs.length) continue;
      const sure = rs.filter((r) => r.confident);
      table[e === ERAS.length ? 'all' : ERAS[e]] = {
        cards: rs.length,
        'name right': pct(rs.filter((r) => r.named).length, rs.length),
        'printing first': pct(rs.filter((r) => r.rank === 0).length, rs.length),
        'in first 3': pct(rs.filter((r) => r.rank >= 0 && r.rank < 3).length, rs.length),
        'says sure': pct(sure.length, rs.length),
        'sure and wrong': sure.filter((r) => r.rank !== 0 && !r.stamped).length,
        'sure, but stamped': sure.filter((r) => r.stamped).length,
      };
    }
    if (Object.keys(table).length) {
      console.log(`\n${condition}, ${group}`);
      console.table(table);
    }
  }
}
