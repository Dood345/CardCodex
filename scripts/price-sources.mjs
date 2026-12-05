// Downloads for scripts/build-prices.mjs. Node built-ins only.
//
// Three sources, each asked for as little as it takes:
//
//  - TCGCSV (https://tcgcsv.com): a daily public copy of TCGplayer's product and price lists, refreshed
//    once a day around 20:00 UTC. Its rules (https://tcgcsv.com/docs): a custom User-Agent, 100 ms between
//    requests, fewer than 10,000 requests a day, and never from an app in a user's hands. One run here is
//    one group list per game and one price list per set (about 900 requests); a set's product list is
//    downloaded once and again only when its price list names a product the stored list does not have.
//  - TCGdex's source repository (https://github.com/tcgdex/cards-database, MIT): one archive, read in
//    memory and never unpacked, for the TCGplayer set and product numbers TCGdex has matched to its cards.
//  - Scryfall's bulk data (https://scryfall.com/docs/api/bulk-data): the "default cards" file the Magic
//    catalog build already uses, which carries the day's prices.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PRICE_CACHE = path.join(ROOT, 'scripts', '.cache', 'prices');
const MTG_CACHE = path.join(ROOT, 'scripts', '.cache', 'mtg');
export const USER_AGENT = 'CardCodex price builder (github.com/Dood345/CardCodex)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/** GET with the build's User-Agent; three tries, a second apart, for a server that hiccups. */
async function get(url, accept = 'application/json') {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: accept } });
      if (res.ok) return res;
      last = new Error(`HTTP ${res.status} for ${url}`);
      // A refusal is an answer: asking again would only be rude.
      if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
    } catch (e) {
      last = e;
    }
    await sleep(1000 * attempt);
  }
  throw last;
}

/* ---------- TCGCSV ---------- */

const TCGCSV = 'https://tcgcsv.com';
/** TCGCSV asks for 100 ms between requests. */
const TCGCSV_PAUSE_MS = 120;
export const TCGCSV_POKEMON = 3;
export const TCGCSV_YUGIOH = 2;

async function tcgcsvJson(url) {
  const res = await get(url);
  const body = await res.json();
  await sleep(TCGCSV_PAUSE_MS);
  if (!body || body.success === false || !Array.isArray(body.results)) throw new Error(`unexpected answer from ${url}`);
  return body.results;
}

/** What the joins read of a product: its number, its name, and the card number and rarity printed on it. */
const slimProduct = (p) => ({
  productId: p.productId,
  name: p.name,
  extendedData: (p.extendedData ?? []).filter((e) => e.name === 'Number' || e.name === 'Rarity').map((e) => ({ name: e.name, value: e.value })),
});

/** When TCGCSV last refreshed its files (ISO timestamp). */
export async function tcgcsvUpdatedAt() {
  const res = await get(`${TCGCSV}/last-updated.txt`, 'text/plain');
  const text = (await res.text()).trim();
  await sleep(TCGCSV_PAUSE_MS);
  const at = new Date(text);
  if (Number.isNaN(at.getTime())) throw new Error(`TCGCSV last-updated.txt is not a date: ${text.slice(0, 40)}`);
  return at.toISOString();
}

/**
 * Every set ("group") of one TCGplayer category with its products and today's prices:
 * `[{ group, products, prices }]`. With `offline`, whatever was downloaded before is used as it is
 * (working on the join without asking the server again).
 */
export async function tcgcsvCategory(categoryId, { offline = false, log = () => {} } = {}) {
  const dir = path.join(PRICE_CACHE, 'tcgcsv', String(categoryId));
  fs.mkdirSync(dir, { recursive: true });
  const groupsFile = path.join(dir, 'groups.json');
  let groups;
  if (offline && fs.existsSync(groupsFile)) groups = readJson(groupsFile);
  else {
    groups = await tcgcsvJson(`${TCGCSV}/tcgplayer/${categoryId}/groups`);
    fs.writeFileSync(groupsFile, JSON.stringify(groups));
  }
  const out = [];
  let requests = 1;
  for (const group of groups) {
    const base = `${TCGCSV}/tcgplayer/${categoryId}/${group.groupId}`;
    const pricesFile = path.join(dir, `${group.groupId}.prices.json`);
    const productsFile = path.join(dir, `${group.groupId}.products.json`);
    let prices;
    if (offline && fs.existsSync(pricesFile)) prices = readJson(pricesFile);
    else {
      prices = await tcgcsvJson(`${base}/prices`);
      requests++;
      fs.writeFileSync(pricesFile, JSON.stringify(prices));
    }
    let products = fs.existsSync(productsFile) ? readJson(productsFile) : null;
    const known = new Set((products ?? []).map((p) => p.productId));
    if (!products || (!offline && prices.some((p) => !known.has(p.productId)))) {
      products = (await tcgcsvJson(`${base}/products`)).map(slimProduct);
      requests++;
      fs.writeFileSync(productsFile, JSON.stringify(products));
    }
    out.push({ group, products, prices });
  }
  log(`  TCGCSV category ${categoryId}: ${groups.length} sets, ${requests} request(s)`);
  return out;
}

/* ---------- TCGdex source archive ---------- */

const TCGDEX_ARCHIVE = 'https://codeload.github.com/tcgdex/cards-database/tar.gz/refs/heads/master';

/** The text files of a .tar.gz, one at a time, without unpacking anything to disk. */
export function* tarTextFiles(gzipped, wanted = () => true) {
  const buf = zlib.gunzipSync(gzipped);
  let longName = null;
  for (let off = 0; off + 512 <= buf.length; ) {
    const header = buf.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const field = (start, len) => {
      const raw = header.subarray(start, start + len);
      const end = raw.indexOf(0);
      return raw.subarray(0, end < 0 ? len : end).toString('utf8');
    };
    const size = parseInt(field(124, 12).trim() || '0', 8);
    const type = field(156, 1) || '0';
    const prefix = field(345, 155);
    const name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    const body = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      // A pax header for the next entry: "<length> path=<name>\n" records.
      const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString('utf8'));
      longName = m ? m[1] : null;
      continue;
    }
    if (type === 'L') {
      longName = body.toString('utf8').replace(/\0+$/, '');
      continue;
    }
    longName = null;
    if ((type === '0' || type === '\0') && wanted(name)) yield { name, text: body.toString('utf8') };
  }
}

/**
 * TCGdex's own record of each English set and card: `[{ path, text }]` for the files under `data/`
 * (a set is `data/<series>/<set>.ts`, a card `data/<series>/<set>/<number>.ts`). The archive is kept
 * for a day.
 */
export async function tcgdexSourceFiles({ offline = false, log = () => {} } = {}) {
  const dir = path.join(PRICE_CACHE, 'tcgdex-src');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'cards-database.tar.gz');
  const fresh = fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 20 * 3600 * 1000;
  if (!(fs.existsSync(file) && (offline || fresh))) {
    const res = await get(TCGDEX_ARCHIVE, '*/*');
    const tmp = `${file}.part`;
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
    fs.renameSync(tmp, file);
    log(`  TCGdex source archive downloaded (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
  }
  const files = [];
  for (const f of tarTextFiles(fs.readFileSync(file), (name) => /^[^/]+\/data\/.+\.ts$/.test(name))) {
    files.push({ path: f.name.replace(/^[^/]+\/data\//, ''), text: f.text });
  }
  return files;
}

/* ---------- Scryfall bulk data ---------- */

const SCRYFALL = 'https://api.scryfall.com';

/**
 * The day's "default cards" bulk file: `{ file, updatedAt }`. The file is the one the Magic catalog
 * build keeps under scripts/.cache/mtg, downloaded once per name.
 */
export async function scryfallBulk({ offline = false, log = () => {} } = {}) {
  fs.mkdirSync(MTG_CACHE, { recursive: true });
  const indexFile = path.join(MTG_CACHE, 'bulk-data.json');
  let index;
  if (offline && fs.existsSync(indexFile)) index = readJson(indexFile);
  else {
    index = await (await get(`${SCRYFALL}/bulk-data`)).json();
    fs.writeFileSync(indexFile, JSON.stringify(index));
    await sleep(150);
  }
  const entry = index.data?.find((b) => b.type === 'default_cards');
  if (!entry) throw new Error('no default_cards entry in Scryfall /bulk-data');
  const url = entry.download_uri ?? entry.jsonl_download_uri;
  const file = path.join(MTG_CACHE, path.basename(new URL(url).pathname));
  if (!fs.existsSync(file)) {
    log(`  GET ${url}`);
    const res = await get(url, '*/*');
    const tmp = `${file}.part`;
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
    fs.renameSync(tmp, file);
    for (const f of fs.readdirSync(MTG_CACHE)) {
      if (f !== path.basename(file) && f.startsWith('default-cards') && !f.endsWith('.part')) fs.rmSync(path.join(MTG_CACHE, f));
    }
  }
  return { file, updatedAt: new Date(entry.updated_at).toISOString() };
}

/** Card objects of a Scryfall bulk file, one at a time (JSON Lines or a JSON array, gzipped or not). */
export async function* readScryfallCards(file) {
  const fd = fs.openSync(file, 'r');
  const magic = Buffer.alloc(2);
  fs.readSync(fd, magic, 0, 2, 0);
  fs.closeSync(fd);
  let input = fs.createReadStream(file);
  if (magic[0] === 0x1f && magic[1] === 0x8b) input = input.pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const raw of rl) {
    const line = raw.trim().replace(/,$/, '');
    if (!line || line === '[' || line === ']') continue;
    yield JSON.parse(line);
  }
}
