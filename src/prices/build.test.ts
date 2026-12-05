import { describe, expect, it } from 'vitest';
import { expandMtgCatalog } from '@/games/mtg/catalog';
import { scryfallCards, scryfallExtras, scryfallSets } from '@/games/mtg/fixture.test-util';
import { buildMtgCatalog, skipReason } from '@/games/mtg/scryfall';
import { expandYgoCatalog } from '@/games/ygo/catalog';
import { ygoFile } from '@/games/ygo/fixture.test-util';
import {
  centsOf,
  classOfSubType,
  mtgCatalogKeys,
  mtgPrices,
  numberKey,
  parentSetIds,
  parseTcgdexSource,
  pokemonPrices,
  sameCardName,
  ygoCatalogPrintings,
  ygoPrices,
  type JoinResult,
  type TcgSet,
} from './build';

/** A card's finishes as `{ label: cents }`, in the row's order. */
function read(result: JoinResult, id: string): [string, number][] {
  const row = result.cards[id] ?? [];
  const out: [string, number][] = [];
  for (let i = 0; i < row.length; i += 2) out.push([result.labels[row[i]][0], row[i + 1]]);
  return out;
}

const product = (productId: number, name: string, number?: string, rarity?: string) => ({
  productId,
  name,
  extendedData: [...(number ? [{ name: 'Number', value: number }] : []), ...(rarity ? [{ name: 'Rarity', value: rarity }] : [])],
});
const price = (productId: number, subTypeName: string, marketPrice: number | null, midPrice: number | null = null, lowPrice: number | null = null) => ({
  productId,
  subTypeName,
  marketPrice,
  midPrice,
  lowPrice,
});

describe('centsOf', () => {
  it('takes the market price, then the middle of the listings, then the lowest', () => {
    expect(centsOf({ marketPrice: 0.3, midPrice: 0.28, lowPrice: 0.02 })).toBe(30);
    expect(centsOf({ marketPrice: null, midPrice: 1.01, lowPrice: 0.5 })).toBe(101);
    expect(centsOf({ marketPrice: null, midPrice: null, lowPrice: 2 })).toBe(200);
    expect(centsOf({ marketPrice: 0, midPrice: null })).toBe(0);
  });
});

describe('matching helpers', () => {
  it('agrees on a collector number however it is padded', () => {
    expect(numberKey('006/189')).toBe('6');
    expect(numberKey('6')).toBe('6');
    expect(numberKey('TG01/TG30')).toBe(numberKey('TG01'));
    expect(numberKey('swsh001')).toBe('SWSH1');
    expect(numberKey('28a')).toBe('28A');
    expect(numberKey('H01')).toBe('H1');
  });

  it('knows a product by the name of its card', () => {
    expect(sameCardName('Pikachu', 'Pikachu (Red Cheeks)')).toBe(true);
    expect(sameCardName('Umbreon ex', 'Umbreon ex - 161/131')).toBe(true);
    expect(sameCardName("Professor's Research", "Professor's Research (Professor Magnolia)")).toBe(true);
    expect(sameCardName('Flabébé', 'Flabebe')).toBe(true);
    expect(sameCardName('Ho-oh', 'Kabutops - 12/12 (Box Topper)')).toBe(false);
    expect(sameCardName('Poliwrath', 'Politoed - 7/95 (League Promo)')).toBe(false);
  });

  it('files a finish under the variant counter it belongs to', () => {
    expect(classOfSubType('Normal')).toBe('n');
    expect(classOfSubType('1st Edition')).toBe('n');
    expect(classOfSubType('Holofoil')).toBe('h');
    expect(classOfSubType('Unlimited Holofoil')).toBe('h');
    expect(classOfSubType('Reverse Holofoil')).toBe('r');
  });

  it('names the parent of a gallery or vault subset', () => {
    expect(parentSetIds('swsh9tg')).toEqual(['swsh9']);
    expect(parentSetIds('swsh12.5gg')).toEqual(['swsh12.5']);
    expect(parentSetIds('sma')).toEqual(['sm115']);
    expect(parentSetIds('sv01')).toEqual([]);
  });
});

const tcgdexFiles = [
  { path: 'Sword & Shield.ts', text: 'const serie = { id: "swsh" }' },
  {
    path: 'Sword & Shield/Darkness Ablaze.ts',
    text: 'const swsh3: Set = {\n\tid: "swsh3",\n\tname: { en: "Darkness Ablaze" },\n\tthirdParty: {\n\t\tcardmarket: 3199,\n\t\ttcgplayer: 2675\n\t}\n}',
  },
  {
    path: 'Sword & Shield/Darkness Ablaze/136.ts',
    text: "const card: Card = {\n\tname: { en: 'Furret' },\n\tvariants: [\n\t\t{ type: 'normal', thirdParty: { cardmarket: 483559, tcgplayer: 219333 } },\n\t\t{ type: 'reverse', thirdParty: { cardmarket: 483559, tcgplayer: 219333 } },\n\t],\n}",
  },
  { path: 'Sword & Shield/Darkness Ablaze/6.ts', text: "const card: Card = { name: { en: 'Pansage' } }" },
  { path: 'Sword & Shield/Brilliant Stars Trainer Gallery.ts', text: 'const set: Set = { id: "swsh9tg", name: { en: "Brilliant Stars Trainer Gallery" } }' },
  { path: 'Sword & Shield/Brilliant Stars.ts', text: 'const set: Set = { id: "swsh9", thirdParty: { tcgplayer: 2948 } }' },
  { path: 'Base/Base Set.ts', text: "const set: Set = { id: 'base1', thirdParty: { tcgplayer: 604 } }" },
  { path: 'Base/Base Set/58.ts', text: 'const card: Card = { thirdParty: { tcgplayer: 147229 }, variants: [{ type: "normal", thirdParty: { tcgplayer: 42402 } }, { type: "normal", thirdParty: { tcgplayer: 107055 } }] }' },
  { path: 'Base/Base Set/12.ts', text: 'const card: Card = { thirdParty: { tcgplayer: 999 } }' },
];

const pokemonTcg: TcgSet[] = [
  {
    group: { groupId: 2675, name: 'SWSH03: Darkness Ablaze', abbreviation: 'DAA' },
    products: [product(219333, 'Furret', '136/189', 'Uncommon'), product(219074, 'Pansage', '006/189', 'Common'), product(1, 'Darkness Ablaze Booster Box')],
    prices: [price(219333, 'Normal', 0.3), price(219333, 'Reverse Holofoil', 0.43), price(219074, 'Normal', 0.13), price(219074, 'Reverse Holofoil', null, 0.32), price(1, 'Normal', 400)],
  },
  {
    group: { groupId: 2948, name: 'SWSH09: Brilliant Stars' },
    products: [product(263872, 'Pikachu', 'TG05/TG30', 'Ultra Rare'), product(5, 'Ninetales', '5/172')],
    prices: [price(263872, 'Holofoil', 8.5), price(5, 'Holofoil', 1)],
  },
  {
    group: { groupId: 604, name: 'Base Set' },
    products: [product(42402, 'Pikachu', '058/102', 'Common'), product(999, 'Kabutops', '012/102')],
    prices: [price(42402, 'Normal', 7.52), price(999, 'Holofoil', 50)],
  },
  {
    group: { groupId: 1663, name: 'Base Set (Shadowless)' },
    products: [product(107055, 'Pikachu', '058/102'), product(147229, 'Pikachu (Red Cheeks)', '058/102')],
    prices: [price(107055, '1st Edition', 207.91), price(107055, 'Unlimited', 59.78), price(147229, 'Unlimited', 112.65)],
  },
  { group: { groupId: 24382, name: 'SVE: Scarlet & Violet Energies' }, products: [product(77, 'Grass Energy', '001')], prices: [price(77, 'Normal', 0.25)] },
];

describe('parseTcgdexSource', () => {
  const source = parseTcgdexSource(tcgdexFiles);

  it('reads the TCGplayer group of each set that has one', () => {
    expect([...source.groups]).toEqual([
      ['swsh3', 2675],
      ['swsh9', 2948],
      ['base1', 604],
    ]);
  });

  it('reads every TCGplayer product of a card, once each', () => {
    expect(source.products.get('swsh3-136')).toEqual([219333]);
    expect(source.products.get('base1-58')).toEqual([147229, 42402, 107055]);
    expect(source.products.has('swsh3-6')).toBe(false);
  });
});

describe('pokemonPrices', () => {
  const source = parseTcgdexSource(tcgdexFiles);
  const cards = [
    { id: 'swsh3-136', set: 'swsh3', num: '136', name: 'Furret' },
    { id: 'swsh3-6', set: 'swsh3', num: '6', name: 'Pansage' },
    { id: 'swsh3-7', set: 'swsh3', num: '7', name: 'Simisage' },
    { id: 'swsh9tg-TG05', set: 'swsh9tg', num: 'TG05', name: 'Pikachu' },
    { id: 'base1-58', set: 'base1', num: '58', name: 'Pikachu' },
    { id: 'base1-12', set: 'base1', num: '12', name: 'Ninetales' },
    { id: 'sve-001', set: 'sve', num: '001', name: 'Grass Energy' },
  ];
  const result = pokemonPrices(cards, source, pokemonTcg, { sve: [24382] });

  it('prices a card by the product TCGdex names for it, every finish', () => {
    expect(read(result, 'swsh3-136')).toEqual([
      ['Normal', 30],
      ['Reverse Holofoil', 43],
    ]);
  });

  it('falls back to the collector number and name inside the set, and to the listing when nothing sold', () => {
    expect(read(result, 'swsh3-6')).toEqual([
      ['Normal', 13],
      ['Reverse Holofoil', 32],
    ]);
  });

  it('looks for a gallery card in its parent set, and in a group added by hand', () => {
    expect(read(result, 'swsh9tg-TG05')).toEqual([['Holofoil', 850]]);
    expect(read(result, 'sve-001')).toEqual([['Normal', 25]]);
  });

  it('lists the plain printing first and names the other versions', () => {
    expect(read(result, 'base1-58')).toEqual([
      ['Normal', 752],
      ['Unlimited · Base Set (Shadowless)', 5978],
      ['Unlimited · Red Cheeks', 11265],
      ['1st Edition · Base Set (Shadowless)', 20791],
    ]);
  });

  it('drops a product whose name is another card’s, and leaves an unmatched card without a price', () => {
    expect(result.cards['base1-12']).toBeUndefined();
    expect(result.cards['swsh3-7']).toBeUndefined();
    expect(result.stats).toMatchObject({ cards: 7, priced: 5, byProduct: 2, byNumber: 3, nameMismatch: 1 });
    expect([...result.missingBySet]).toEqual([
      ['swsh3', 1],
      ['base1', 1],
    ]);
  });

  it('never prices a sealed product as a card', () => {
    expect(Object.values(result.cards).flat()).not.toContain(40000);
  });
});

describe('ygoPrices', () => {
  const tcg: TcgSet[] = [
    {
      group: { groupId: 330, name: 'The Legend of Blue Eyes White Dragon' },
      products: [product(21715, 'Blue-Eyes White Dragon', 'LOB-001', 'Ultra Rare'), product(21716, 'Dark Magician', 'LOB-005', 'Ultra Rare')],
      prices: [price(21715, 'Unlimited', 118.53), price(21715, '1st Edition', 3799.92), price(21716, 'Unlimited', 60)],
    },
    {
      group: { groupId: 23050, name: 'Legend of Blue Eyes White Dragon (25th Anniversary Edition)' },
      products: [product(500, 'Blue-Eyes White Dragon', 'LOB-EN001', 'Ultra Rare'), product(501, 'Blue-Eyes White Dragon', 'LOB-EN001', 'Ultimate Rare')],
      prices: [price(500, 'Unlimited', 39.83), price(501, 'Unlimited', 12.5)],
    },
    {
      group: { groupId: 22881, name: 'Legend of Blue Eyes White Dragon (Worldwide English)' },
      products: [product(600, 'Blue-Eyes White Dragon', 'LOB-EN001', 'Ultra Rare')],
      prices: [price(600, 'Unlimited', 37.53)],
    },
    { group: { groupId: 9, name: 'Mystery Promos' }, products: [product(700, 'Number 39: Utopia', 'PRM-EN001', 'Super Rare')], prices: [price(700, 'Limited', 4)] },
  ];
  const printings = [...ygoCatalogPrintings(ygoFile), { id: 'LOB-E001', set: 'lob', num: 'LOB-E001', name: 'Blue-Eyes White Dragon' }];
  const result = ygoPrices(printings, tcg);

  it('prices a printing by its printed code, one finish per rarity and edition, cheapest first', () => {
    expect(read(result, 'LOB-001')).toEqual([
      ['Ultra Rare', 11853],
      ['Ultra Rare · 1st Edition', 379992],
    ]);
    expect(read(result, 'LOB-EN001')).toEqual([
      ['Ultimate Rare', 1250],
      ['Ultra Rare', 3983],
    ]);
  });

  it('reads the Worldwide English codes as the cards print them', () => {
    expect(read(result, 'LOB-E001')).toEqual([['Ultra Rare', 3753]]);
  });

  it('gives a code printed on two cards to the card the product names', () => {
    expect(result.cards['PRM-EN001']).toBeUndefined();
    expect(read(result, 'PRM-EN001~84013237')).toEqual([['Super Rare · Limited', 400]]);
    expect(result.stats).toMatchObject({ cards: 8, priced: 5, nameMismatch: 1 });
  });

  it('counts every finish as a normal copy', () => {
    expect(new Set(result.labels.map((l) => l[1]))).toEqual(new Set(['n']));
  });
});

describe('mtgPrices', () => {
  const known = new Set(['m10-146', 'lea-161', 'sld-1']);
  const result = mtgPrices(
    [
      { set: 'M10', collector_number: '146', prices: { usd: '1.25', usd_foil: '9.50', usd_etched: null, eur: '1.10', tix: '0.02' } },
      { set: 'lea', collector_number: '161', prices: { usd: '450.00', usd_foil: null } },
      { set: 'sld', collector_number: '1', prices: { usd: null, usd_foil: '30', usd_etched: '25.5' } },
      { set: 'isd', collector_number: '51', prices: { usd: '2.00' } },
      { set: 'm10', collector_number: '146', prices: null },
    ],
    known,
  );

  it('reads the dollar prices of each finish, nonfoil first', () => {
    expect(read(result, 'm10-146')).toEqual([
      ['Nonfoil', 125],
      ['Foil', 950],
    ]);
    expect(read(result, 'lea-161')).toEqual([['Nonfoil', 45000]]);
    expect(read(result, 'sld-1')).toEqual([
      ['Foil', 3000],
      ['Etched foil', 2550],
    ]);
  });

  it('leaves out a printing the catalog does not hold', () => {
    expect(result.cards['isd-51']).toBeUndefined();
    expect(result.stats.unknown).toBe(1);
  });
});

describe('the keys of a price file are the catalog ids', () => {
  it('for Yu-Gi-Oh!, the id after "ygo:"', () => {
    expect(ygoCatalogPrintings(ygoFile).map((p) => `ygo:${p.id}`)).toEqual(expandYgoCatalog(ygoFile).cards.map((c) => c.id));
    expect(ygoCatalogPrintings(ygoFile)[0]).toEqual({ id: 'LOB-001', set: 'lob', num: 'LOB-001', name: 'Blue-Eyes White Dragon' });
  });

  it('for Magic, the id after "mtg:", for exactly the cards the build script passes on', () => {
    const all = [...scryfallCards, ...scryfallExtras];
    const { file } = buildMtgCatalog(all, scryfallSets, '2026-01-01T00:00:00Z');
    const keys = mtgCatalogKeys(file);
    expect([...keys].map((k) => `mtg:${k}`).sort()).toEqual(
      expandMtgCatalog(file)
        .cards.map((c) => c.id)
        .sort(),
    );
    const passed = all.filter((c) => !skipReason(c));
    const result = mtgPrices(
      passed.map((c) => ({ set: c.set, collector_number: c.collector_number, prices: { usd: '1.00' } })),
      keys,
    );
    expect(result.stats).toMatchObject({ unknown: 0, priced: keys.size });
  });
});
