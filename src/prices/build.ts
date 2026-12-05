/**
 * Build side of the price files (scripts/build-prices.mjs): matching each source's price rows to the
 * catalog's card ids. Pure, so the joins are unit-tested; no runtime imports, because the build script
 * loads this file through Node's type stripping.
 *
 *  - Pokémon and Yu-Gi-Oh!: TCGplayer's product and price lists as TCGCSV republishes them. A Pokémon
 *    card is matched by the TCGplayer product number TCGdex recorded for it, else by its collector number
 *    inside the TCGplayer set TCGdex names for its set; a Yu-Gi-Oh! printing by its printed code.
 *  - Magic: the `prices` of Scryfall's card objects, which are TCGplayer's market prices too.
 */
import type { PriceClass, PriceLabel } from './format';

/* ---------- TCGplayer rows (TCGCSV) ---------- */

export interface TcgGroup {
  groupId: number;
  name: string;
  abbreviation?: string | null;
}
export interface TcgProduct {
  productId: number;
  name: string;
  cleanName?: string | null;
  extendedData?: { name: string; value: string }[] | null;
}
export interface TcgPrice {
  productId: number;
  lowPrice?: number | null;
  midPrice?: number | null;
  marketPrice?: number | null;
  subTypeName: string;
}
export interface TcgSet {
  group: TcgGroup;
  products: TcgProduct[];
  prices: TcgPrice[];
}

/**
 * The estimate of a price row in cents: the market price (an average of recent sales), else the middle
 * of the listings, else the lowest listing. 0 when the row has no usable number.
 */
export function centsOf(p: Pick<TcgPrice, 'lowPrice' | 'midPrice' | 'marketPrice'>): number {
  for (const v of [p.marketPrice, p.midPrice, p.lowPrice]) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return Math.round(v * 100);
  }
  return 0;
}

/** The file's label table while it is being built. */
export class LabelTable {
  readonly list: PriceLabel[] = [];
  private readonly index = new Map<string, number>();

  id(name: string, cls: PriceClass): number {
    const key = `${cls}\u0000${name}`;
    let i = this.index.get(key);
    if (i === undefined) {
      i = this.list.length;
      this.list.push([name, cls]);
      this.index.set(key, i);
    }
    return i;
  }
}

/** One card's finishes while they are collected: label → the lowest price seen under it. */
class Row {
  private readonly cents = new Map<number, number>();

  add(label: number, cents: number): void {
    if (!(cents > 0)) return;
    const had = this.cents.get(label);
    if (had === undefined || cents < had) this.cents.set(label, cents);
  }

  get size(): number {
    return this.cents.size;
  }

  /**
   * `[label, cents, …]`. The app counts a copy of unknown finish at the first listed price
   * (src/prices/format.ts, basePrice), so the order says which that is: the label table's order (the
   * plain finishes are entered first), or the cheapest first.
   */
  flat(order: 'label' | 'price' = 'label'): number[] {
    return [...this.cents.entries()].sort((a, b) => (order === 'price' ? a[1] - b[1] : 0) || a[0] - b[0]).flat();
  }
}

/** Which variant counter a TCGplayer finish belongs to. */
export function classOfSubType(subType: string): PriceClass {
  if (/reverse/i.test(subType)) return 'r';
  if (/holo|foil/i.test(subType)) return 'h';
  return 'n';
}

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

/** TCGplayer writes "Pikachu (Secret)" and "Charizard - 4/102": the name before the note. */
const bareName = (name: string): string => name.replace(/\s+-\s+[^-]*$/, '').replace(/\s*\([^)]*\)/g, '');

/** Whether a product's name is the card's, give or take a note in brackets or a suffix one side leaves out. */
export function sameCardName(cardName: string, productName: string): boolean {
  const a = fold(cardName);
  if (!a) return false;
  const full = fold(productName);
  const bare = fold(bareName(productName));
  return full === a || bare === a || full.startsWith(a) || (bare.length >= 3 && a.startsWith(bare)) || (bare.length >= 4 && a.includes(bare));
}

const dataOf = (p: TcgProduct, field: string): string | undefined => p.extendedData?.find((e) => e.name === field)?.value;

/* ---------- Pokémon ---------- */

/** What TCGdex's source files say about TCGplayer: the set ("group") of each set and the products of each card. */
export interface TcgdexSource {
  /** TCGdex set id → TCGplayer group id. */
  groups: Map<string, number>;
  /** Card id ("swsh3-136") → TCGplayer product ids. */
  products: Map<string, number[]>;
}

/**
 * Reads TCGdex's source files (`<series>/<set>.ts` for a set, `<series>/<set>/<number>.ts` for a card).
 * They are TypeScript, read here as text: a set's `id`, and the `tcgplayer` numbers under `thirdParty`.
 */
export function parseTcgdexSource(files: Iterable<{ path: string; text: string }>): TcgdexSource {
  const setIdByDir = new Map<string, string>();
  const groups = new Map<string, number>();
  const cardFiles: { dir: string; local: string; text: string }[] = [];
  for (const { path, text } of files) {
    const parts = path.replace(/\.ts$/, '').split('/');
    if (parts.length === 2) {
      const id = /\bid:\s*["']([^"']+)["']/.exec(text)?.[1];
      if (!id) continue;
      setIdByDir.set(parts.join('/'), id);
      const third = /thirdParty:\s*\{([^}]*)\}/.exec(text)?.[1];
      const group = third && /tcgplayer:\s*(\d+)/.exec(third)?.[1];
      if (group) groups.set(id, Number(group));
    } else if (parts.length === 3) {
      cardFiles.push({ dir: `${parts[0]}/${parts[1]}`, local: parts[2], text });
    }
  }
  const products = new Map<string, number[]>();
  for (const { dir, local, text } of cardFiles) {
    const set = setIdByDir.get(dir);
    if (!set) continue;
    const ids = [...new Set([...text.matchAll(/tcgplayer:\s*(\d+)/g)].map((m) => Number(m[1])))];
    if (ids.length) products.set(`${set}-${local}`, ids);
  }
  return { groups, products };
}

/**
 * A collector number as both sides can agree on it: the part before the "/", upper case, without the
 * zeros that pad it ("006/189" and "6" → "6", "TG01/TG30" and "TG01" → "TG1", "SWSH001" → "SWSH1").
 */
export function numberKey(num: string): string {
  const n = num.split('/')[0].trim().toUpperCase().replace(/\s+/g, '');
  const m = /^([^0-9]*)0*(\d+)(.*)$/.exec(n);
  return m ? `${m[1]}${m[2]}${m[3]}` : n;
}

export interface PriceCard {
  id: string;
  set: string;
  num: string;
  name: string;
}

export interface JoinResult {
  labels: PriceLabel[];
  /** Card id as the catalog has it → `[label, cents, …]`. */
  cards: Record<string, number[]>;
  stats: Record<string, number>;
  /** Cards without a price, counted by set id. */
  missingBySet: Map<string, number>;
}

/**
 * TCGdex files some cards under a set of their own where TCGplayer keeps them in the parent set: the
 * Trainer Gallery ("swsh9tg" → "swsh9"), the Galarian Gallery ("swsh12.5gg"), the Shiny Vault
 * ("swsh4.5sv", "sma" → "sm115").
 */
export function parentSetIds(setId: string): string[] {
  const out: string[] = [];
  const m = /^(.*?\d(?:\.\d)?)(tg|gg|sv|cc)$/.exec(setId);
  if (m) out.push(m[1]);
  if (setId === 'sma') out.push('sm115');
  return out;
}

/**
 * Prices for Pokémon cards. A card takes every finish of its products: the ones TCGdex names for it,
 * else the products of its set's TCGplayer group (or its parent set's) that carry its collector number
 * and its name. `extraGroups` adds TCGplayer groups to a set by hand (a set TCGdex has no group for).
 */
export function pokemonPrices(cards: Iterable<PriceCard>, source: TcgdexSource, tcg: Iterable<TcgSet>, extraGroups: Record<string, number[]> = {}): JoinResult {
  const labels = new LabelTable();
  // The order finishes are listed in: the plain ones first.
  for (const [name, cls] of [
    ['Normal', 'n'],
    ['Holofoil', 'h'],
    ['Reverse Holofoil', 'r'],
    ['Unlimited', 'n'],
    ['Unlimited Holofoil', 'h'],
    ['1st Edition', 'n'],
    ['1st Edition Holofoil', 'h'],
  ] as PriceLabel[])
    labels.id(name, cls);

  const productById = new Map<number, TcgProduct>();
  const groupOfProduct = new Map<number, TcgGroup>();
  const pricesByProduct = new Map<number, TcgPrice[]>();
  const byGroupNumber = new Map<number, Map<string, TcgProduct[]>>();
  for (const { group, products, prices } of tcg) {
    const byNumber = new Map<string, TcgProduct[]>();
    for (const p of products) {
      productById.set(p.productId, p);
      groupOfProduct.set(p.productId, group);
      const number = dataOf(p, 'Number');
      if (!number) continue;
      const key = numberKey(number);
      const list = byNumber.get(key);
      if (list) list.push(p);
      else byNumber.set(key, [p]);
    }
    byGroupNumber.set(group.groupId, byNumber);
    for (const price of prices) {
      const list = pricesByProduct.get(price.productId);
      if (list) list.push(price);
      else pricesByProduct.set(price.productId, [price]);
    }
  }

  const groupsOfSet = (setId: string): number[] => {
    const out: number[] = [];
    for (const id of [setId, ...parentSetIds(setId)]) {
      const g = source.groups.get(id);
      if (g !== undefined) out.push(g);
    }
    out.push(...(extraGroups[setId] ?? []));
    return [...new Set(out)];
  };

  const out: Record<string, number[]> = {};
  const stats = { cards: 0, priced: 0, byProduct: 0, byNumber: 0, nameMismatch: 0 };
  const missingBySet = new Map<string, number>();
  for (const card of cards) {
    stats.cards++;
    let products: TcgProduct[] = [];
    let how: 'byProduct' | 'byNumber' = 'byProduct';
    for (const id of source.products.get(card.id) ?? []) {
      const p = productById.get(id);
      // TCGdex admits some of its matches are wrong: one whose name is another card's is dropped.
      if (!p) continue;
      if (sameCardName(card.name, p.name)) products.push(p);
      else stats.nameMismatch++;
    }
    if (!products.length) {
      how = 'byNumber';
      const key = numberKey(card.num);
      for (const g of groupsOfSet(card.set)) {
        products = (byGroupNumber.get(g)?.get(key) ?? []).filter((p) => sameCardName(card.name, p.name));
        if (products.length) break;
      }
    }
    const row = new Row();
    const others = new Row();
    // Several products for one card are its other versions: a patterned or stamped one (the note in the
    // product's name says which), or the same card in another TCGplayer set (Base Set's "Shadowless").
    // The plain one is the product of the card's own set with the shortest name; its finishes go unmarked.
    const home = source.groups.get(card.set);
    const plain = products.reduce<TcgProduct | undefined>((best, p) => {
      if (!best) return p;
      const a = groupOfProduct.get(p.productId)?.groupId === home ? 0 : 1;
      const b = groupOfProduct.get(best.productId)?.groupId === home ? 0 : 1;
      return a < b || (a === b && p.name.length < best.name.length) ? p : best;
    }, undefined);
    for (const p of products) {
      let note = '';
      if (p !== plain) {
        const group = groupOfProduct.get(p.productId);
        note = /\(([^)]*)\)\s*(?:\[[^\]]*\]\s*)?$/.exec(p.name)?.[1] ?? (group && group.groupId !== groupOfProduct.get(plain!.productId)?.groupId ? group.name : 'other version');
      }
      for (const price of pricesByProduct.get(p.productId) ?? []) {
        const cents = centsOf(price);
        if (!cents) continue;
        const name = note ? `${price.subTypeName} · ${note}` : price.subTypeName;
        (p === plain ? row : others).add(labels.id(name, classOfSubType(price.subTypeName)), cents);
      }
    }
    if (row.size || others.size) {
      // The plain printing's finishes first, then the other versions, cheapest first.
      out[card.id] = [...row.flat(), ...others.flat('price')];
      stats.priced++;
      stats[how]++;
    } else missingBySet.set(card.set, (missingBySet.get(card.set) ?? 0) + 1);
  }
  return { labels: labels.list, cards: out, stats, missingBySet };
}

/* ---------- Yu-Gi-Oh! ---------- */

export interface YgoPricePrinting extends PriceCard {
  /** The printed code, "LOB-EN001" (`num` of the catalog card). */
  num: string;
}

const EDITION_NOTE: Record<string, string> = { Unlimited: '', Normal: '' };

/**
 * Prices for Yu-Gi-Oh! printings: every TCGplayer product that carries the printed code, one finish
 * per rarity and edition ("Ultra Rare", "Ultra Rare · 1st Edition"), cheapest first. All of them count as
 * normal copies: the collection does not record a rarity, so a copy is estimated at the cheapest.
 */
export function ygoPrices(printings: Iterable<YgoPricePrinting>, tcg: Iterable<TcgSet>): JoinResult {
  const labels = new LabelTable();
  const byCode = new Map<string, TcgProduct[]>();
  const pricesByProduct = new Map<number, TcgPrice[]>();
  for (const { group, products, prices } of tcg) {
    // TCGplayer writes the codes of the "Worldwide English" printings as "LOB-EN001"; the cards say "LOB-E001".
    const worldwide = /\(Worldwide English\)\s*$/i.test(group.name);
    for (const p of products) {
      let code = dataOf(p, 'Number')?.trim().toUpperCase();
      if (!code) continue;
      if (worldwide) code = code.replace(/^([A-Z0-9]+)-EN(\d+)$/, '$1-E$2');
      const list = byCode.get(code);
      if (list) list.push(p);
      else byCode.set(code, [p]);
    }
    for (const price of prices) {
      const list = pricesByProduct.get(price.productId);
      if (list) list.push(price);
      else pricesByProduct.set(price.productId, [price]);
    }
  }
  const out: Record<string, number[]> = {};
  const stats = { cards: 0, priced: 0, nameMismatch: 0 };
  const missingBySet = new Map<string, number>();
  for (const card of printings) {
    stats.cards++;
    const row = new Row();
    for (const p of byCode.get(card.num.trim().toUpperCase()) ?? []) {
      if (!sameCardName(card.name, p.name)) {
        stats.nameMismatch++;
        continue;
      }
      const rarity = dataOf(p, 'Rarity')?.trim() || 'Unknown rarity';
      for (const price of pricesByProduct.get(p.productId) ?? []) {
        const cents = centsOf(price);
        if (!cents) continue;
        const edition = EDITION_NOTE[price.subTypeName] ?? price.subTypeName;
        row.add(labels.id(edition ? `${rarity} · ${edition}` : rarity, 'n'), cents);
      }
    }
    if (row.size) {
      out[card.id] = row.flat('price');
      stats.priced++;
    } else missingBySet.set(card.set, (missingBySet.get(card.set) ?? 0) + 1);
  }
  return { labels: labels.list, cards: out, stats, missingBySet };
}

/* ---------- Magic ---------- */

export interface ScryfallPriced {
  set: string;
  collector_number: string;
  prices?: Record<string, string | null | undefined> | null;
}

const MTG_FINISHES: [field: string, label: string, cls: PriceClass][] = [
  ['usd', 'Nonfoil', 'n'],
  ['usd_foil', 'Foil', 'h'],
  ['usd_etched', 'Etched foil', 'h'],
];

/**
 * Prices for Magic printings from Scryfall's card objects (the caller passes the paper ones the catalog
 * keeps). `known` is the catalog's card ids without their prefix; a printing outside it is left out.
 */
export function mtgPrices(cards: Iterable<ScryfallPriced>, known: ReadonlySet<string>): JoinResult {
  const labels = new LabelTable();
  for (const [, name, cls] of MTG_FINISHES) labels.id(name, cls);
  const out: Record<string, number[]> = {};
  const stats = { cards: 0, priced: 0, unknown: 0 };
  const missingBySet = new Map<string, number>();
  for (const c of cards) {
    const set = c.set.toLowerCase();
    const id = `${set}-${c.collector_number.trim()}`;
    if (!known.has(id)) {
      stats.unknown++;
      continue;
    }
    stats.cards++;
    const row = new Row();
    for (const [field, name, cls] of MTG_FINISHES) {
      const cents = Math.round(Number(c.prices?.[field] ?? 0) * 100);
      if (Number.isFinite(cents) && cents > 0) row.add(labels.id(name, cls), cents);
    }
    if (row.size) {
      out[id] = row.flat();
      stats.priced++;
    } else missingBySet.set(set, (missingBySet.get(set) ?? 0) + 1);
  }
  return { labels: labels.list, cards: out, stats, missingBySet };
}

/* ---------- the catalogs' card ids, without the game's prefix ---------- */

/**
 * The printings of the Yu-Gi-Oh! catalog file under the keys the app's ids have after "ygo:"
 * (src/games/ygo/catalog.ts, expandYgoCatalog): the printed code, with "~passcode" on a code that
 * repeats.
 */
export function ygoCatalogPrintings(file: { sets: { id: string }[]; cards: { pc: number; name: string }[]; printings: [number, number, string, ...unknown[]][] }): YgoPricePrinting[] {
  const out: YgoPricePrinting[] = [];
  const seen = new Set<string>();
  for (const [ci, si, code] of file.printings) {
    const card = file.cards[ci];
    const set = file.sets[si];
    if (!card || !set) continue;
    const id = seen.has(code) ? `${code}~${card.pc}` : code;
    seen.add(code);
    out.push({ id, set: set.id, num: code, name: card.name });
  }
  return out;
}

/** The printings of the Magic catalog file under the keys the app's ids have after "mtg:": "<set>-<collector number>". */
export function mtgCatalogKeys(file: { sets: { id: string }[]; printings: [number, number, string, ...unknown[]][] }): Set<string> {
  const out = new Set<string>();
  for (const [, si, num] of file.printings) {
    const set = file.sets[si];
    if (set) out.add(`${set.id}-${num}`);
  }
  return out;
}
