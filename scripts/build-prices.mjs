#!/usr/bin/env node
// Builds the daily price files: an estimated value for every card the catalogs hold, where a source
// has one. Node built-ins only (plus src/prices/build.ts and src/games/mtg/scryfall.ts, run through
// Node's type stripping).
//
//   node scripts/build-prices.mjs [--game pokemon|ygo|mtg] [--out <dir>] [--offline]
//
// Writes <out>/pokemon.json, ygo.json, mtg.json (the format of src/prices/format.ts), index.json (what
// was built, when, how much of each catalog has a price) and README.md. The default <out> is
// scripts/.cache/prices/out. Nothing is written under public/: the files are not part of the app, they
// are published from the repository's `prices` branch by .github/workflows/prices.yml, where the app
// fetches them (src/data/prices.ts). --offline reuses the last downloads (working on the joins).
//
// Sources (scripts/price-sources.mjs says what is asked of each):
//   Pokémon     TCGplayer market prices as TCGCSV republishes them, matched to our cards with the
//               TCGplayer numbers in TCGdex's source repository, else by collector number and name.
//   Yu-Gi-Oh!   the same TCGCSV lists, matched by the printed code ("LOB-EN001") and name.
//   Magic       the `prices` of Scryfall's daily bulk file (TCGplayer market prices too).
// A price is in US cents, for a near-mint copy. It is an estimate: see README.md, "Card values".
//
// A game whose source fails keeps the file already in <out> (the workflow puts yesterday's there
// first), the other games are still written, and the exit code is 1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { skipReason } from '../src/games/mtg/scryfall.ts';
import { mtgCatalogKeys, mtgPrices, parseTcgdexSource, pokemonPrices, ygoCatalogPrintings, ygoPrices } from '../src/prices/build.ts';
import { PRICE_CACHE, readScryfallCards, scryfallBulk, TCGCSV_POKEMON, TCGCSV_YUGIOH, tcgcsvCategory, tcgcsvUpdatedAt, tcgdexSourceFiles } from './price-sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public', 'data');
const args = process.argv.slice(2);
const argOf = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const OFFLINE = args.includes('--offline');
const OUT = path.resolve(argOf('--out') ?? path.join(PRICE_CACHE, 'out'));
const ONLY = argOf('--game');
const GAMES = ['pokemon', 'ygo', 'mtg'];
if (ONLY && !GAMES.includes(ONLY)) {
  console.error(`unknown game "${ONLY}" (one of ${GAMES.join(', ')})`);
  process.exit(2);
}

const log = (...a) => console.log(...a);
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const opts = { offline: OFFLINE, log };

/**
 * TCGplayer sets ("groups") for the Pokémon sets TCGdex names none for, or files differently, read off
 * TCGCSV's group list (https://tcgcsv.com/tcgplayer/3/groups).
 */
const POKEMON_EXTRA_GROUPS = {
  sma: [2594], // Hidden Fates: Shiny Vault
  g1: [1729], // Generations: Radiant Collection (the RC numbers)
  bw11: [1465], // Legendary Treasures: Radiant Collection
  sve: [24382], // SVE: Scarlet & Violet Energies
  mee: [24461], // MEE: Mega Evolution Energies
  mfb: [23330], // My First Battle
  '2021swsh': [2782], // McDonald's 25th Anniversary Promos
};

/** The least share of a catalog that must come out priced; less means a source or a join broke. */
const MIN_SHARE = { pokemon: 0.9, ygo: 0.75, mtg: 0.8 };

const SOURCES = {
  pokemon: 'TCGplayer market prices by way of TCGCSV, matched to cards with TCGdex',
  ygo: 'TCGplayer market prices by way of TCGCSV',
  mtg: 'TCGplayer market prices by way of Scryfall',
};

let tcgcsvAt;
const tcgcsvAsOf = async () => (tcgcsvAt ??= OFFLINE ? new Date(fs.statSync(path.join(PRICE_CACHE, 'tcgcsv', '3', 'groups.json')).mtimeMs).toISOString() : await tcgcsvUpdatedAt());

async function buildPokemon() {
  const catalog = readJson(path.join(DATA, 'catalog.json'));
  const source = parseTcgdexSource(await tcgdexSourceFiles(opts));
  if (source.groups.size < 100 || source.products.size < 10000) throw new Error(`TCGdex source read badly: ${source.groups.size} sets, ${source.products.size} cards with a product`);
  const tcg = await tcgcsvCategory(TCGCSV_POKEMON, opts);
  const known = new Set(tcg.map((t) => t.group.groupId));
  for (const [set, groups] of Object.entries(POKEMON_EXTRA_GROUPS)) {
    for (const g of groups) if (!known.has(g)) log(`  note: TCGplayer group ${g} (for ${set}) is not in TCGCSV's list any more`);
  }
  return { ...pokemonPrices(catalog.cards, source, tcg, POKEMON_EXTRA_GROUPS), asOf: await tcgcsvAsOf() };
}

async function buildYgo() {
  const catalog = readJson(path.join(DATA, 'ygo', 'catalog.json'));
  const tcg = await tcgcsvCategory(TCGCSV_YUGIOH, opts);
  return { ...ygoPrices(ygoCatalogPrintings(catalog), tcg), asOf: await tcgcsvAsOf() };
}

async function buildMtg() {
  const catalog = readJson(path.join(DATA, 'mtg', 'catalog.json'));
  const { file, updatedAt } = await scryfallBulk(opts);
  const cards = [];
  for await (const c of readScryfallCards(file)) {
    // The catalog's own rule for what is a paper card; only the fields the join reads are kept.
    if (!skipReason(c)) cards.push({ set: c.set, collector_number: c.collector_number, prices: c.prices });
  }
  return { ...mtgPrices(cards, mtgCatalogKeys(catalog)), asOf: updatedAt };
}

const BUILDERS = { pokemon: buildPokemon, ygo: buildYgo, mtg: buildMtg };

fs.mkdirSync(OUT, { recursive: true });
const builtAt = new Date().toISOString();
const indexFile = path.join(OUT, 'index.json');
const index = fs.existsSync(indexFile) ? readJson(indexFile) : { version: 1, games: {} };
index.version = 1;
index.games ??= {};
const failed = [];

for (const game of ONLY ? [ONLY] : GAMES) {
  log(`${game}...`);
  try {
    const { labels, cards, stats, missingBySet, asOf } = await BUILDERS[game]();
    const share = stats.priced / Math.max(1, stats.cards);
    log(`  ${stats.priced.toLocaleString()} of ${stats.cards.toLocaleString()} cards priced (${(share * 100).toFixed(1)}%), ${labels.length} finishes; ${JSON.stringify(stats)}`);
    const worst = [...missingBySet].sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (worst.length) log(`  most cards without a price: ${worst.map(([s, n]) => `${s} ${n}`).join(', ')}`);
    if (share < MIN_SHARE[game]) throw new Error(`only ${(share * 100).toFixed(1)}% of the ${game} catalog has a price (at least ${MIN_SHARE[game] * 100}% expected)`);
    for (const [id, row] of Object.entries(cards)) {
      if (row.length < 2 || row.length % 2) throw new Error(`bad price row for ${id}`);
      for (let i = 0; i < row.length; i += 2) {
        if (!labels[row[i]] || !Number.isInteger(row[i + 1]) || row[i + 1] <= 0) throw new Error(`bad price for ${id}: ${row}`);
      }
    }
    // Keys in order: the file changes little from day to day and compresses well.
    const sorted = Object.fromEntries(Object.keys(cards).sort().map((k) => [k, cards[k]]));
    const file = { version: 1, game, builtAt, asOf, currency: 'USD', source: SOURCES[game], labels, cards: sorted };
    const json = JSON.stringify(file);
    fs.writeFileSync(path.join(OUT, `${game}.json`), json);
    index.games[game] = { builtAt, asOf, cards: stats.cards, priced: stats.priced, bytes: json.length, gzipped: zlib.gzipSync(json).length };
    log(`  ${game}.json ${(json.length / 1e6).toFixed(2)} MB (${(index.games[game].gzipped / 1e6).toFixed(2)} MB gzipped), prices as of ${asOf}`);
  } catch (e) {
    failed.push(game);
    console.error(`  FAILED ${game}: ${e?.stack ?? e}`);
  }
}

index.builtAt = builtAt;
fs.writeFileSync(indexFile, JSON.stringify(index, null, 2) + '\n');
fs.writeFileSync(
  path.join(OUT, 'README.md'),
  `# CardCodex price files

Built once a day by \`scripts/build-prices.mjs\` on the main branch (\`.github/workflows/prices.yml\`); this
branch holds only its latest output and is rewritten every time. The app downloads \`pokemon.json\`,
\`ygo.json\` and \`mtg.json\` from here to show an estimated value beside a card.

A price is TCGplayer's market price for a near-mint copy, in US cents: an estimate, a day old at best.

| Game | Source |
| --- | --- |
| Pokémon | ${SOURCES.pokemon} |
| Yu-Gi-Oh! | ${SOURCES.ygo} |
| Magic | ${SOURCES.mtg} |

- TCGCSV: https://tcgcsv.com
- TCGdex: https://tcgdex.dev
- Scryfall: https://scryfall.com

\`index.json\` says when each file was built and how much of the catalog it prices.
`,
);

if (failed.length) {
  console.error(`\nFAILED: ${failed.join(', ')} (the other files were written)`);
  process.exit(1);
}
log(`\nwrote ${path.relative(ROOT, OUT) || OUT}`);
